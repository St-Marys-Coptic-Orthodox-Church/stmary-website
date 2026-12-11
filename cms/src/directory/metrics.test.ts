// Tests for the dashboard and visits calculations. All names and data are made up.
import { describe, expect, it } from "vitest";
import type { Household, Person, PersonLevel, Visit } from "./types";
import {
    addDays,
    callList,
    familyCount,
    isOverdue,
    lastVisit,
    livingPeople,
    notReviewed,
    openFollowUps,
    recentVisits,
    tierCounts,
    unvisited,
    upcomingBirthdays,
    type Family
} from "./metrics";
import { famName, isoDay } from "./people";
import { withTier } from "./metrics";

const TODAY = "2026-12-06";

const person = (id: string, extra: Partial<Person> = {}): Person => ({ id, first: id.toUpperCase(), last: "Test", ...extra });

const family = (id: string, people: Person[], extra: {
    household?: Partial<Household>;
    visits?: Partial<Visit>[];
    levels?: Record<string, PersonLevel>;
} = {}): Family => ({
    household: { id, people, ...extra.household },
    visits: (extra.visits ?? []).map((v, i) => ({ id: `${id}-v${i}`, date: "2026-01-01", type: "Home visit", loggedBy: "x@example.com", ...v })),
    levels: extra.levels ?? {}
});

describe("dates", () => {
    it("adds and subtracts days across months and years", () => {
        expect(addDays("2026-12-06", -182)).toBe("2026-06-07");
        expect(addDays("2026-12-06", -365)).toBe("2025-12-06");
        expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    });

    it("uses the local date, not UTC", () => {
        expect(isoDay(new Date(2026, 11, 6, 23, 30))).toBe("2026-12-06");
    });
});

describe("living people and families", () => {
    const families = [
        family("a", [person("a1"), person("a2", { status: "reposed" }), person("a3", { status: "moved" })]),
        family("b", [person("b1", { status: "reposed" })]),
        family("c", [person("c1")], { household: { archived: true } })
    ];

    it("counts everyone except the reposed and those who moved away, in families that aren't archived", () => {
        expect(livingPeople(families).map(r => r.person.id)).toEqual(["a1"]);
    });

    it("leaves people who moved away out of birthdays too", () => {
        const moved = [family("m", [person("m1", { status: "moved", dob: "1990-12-10" })])];
        expect(upcomingBirthdays(moved, TODAY)).toEqual([]);
    });

    it("counts only active families with a living member", () => {
        expect(familyCount(families)).toBe(1);
    });

    it("names a family after its head", () => {
        expect(famName({ people: [person("k", { last: "Kid" }), person("h", { last: "Head", relation: "head" })] })).toBe("Head");
        expect(famName({})).toBe("Family");
    });
});

describe("tier counts", () => {
    it("counts each tier and people with none", () => {
        const rows = livingPeople([family("a", [person("p1"), person("p2"), person("p3"), person("p4")], {
            levels: {
                p1: { tier: "Steady" },
                p2: { tier: "Steady" },
                p3: { tier: "" },
                gone: { tier: "Drifting" } // no longer in the family: ignored
            }
        })]);
        expect(tierCounts(rows)).toEqual({ "Highly engaged": 0, Steady: 2, Drifting: 0, Disconnected: 0, "": 2 });
    });
});

describe("setting a tier", () => {
    it("dates it, adds to the history, and does nothing when it's already that tier", () => {
        const level = { tier: "Steady" as const, tierDate: "2026-01-01", tierHistory: [{ tier: "Steady" as const, date: "2026-01-01" }] };
        expect(withTier(level, "Drifting", "2026-12-10")).toEqual({ tier: "Drifting", tierDate: "2026-12-10",
            tierHistory: [...level.tierHistory, { tier: "Drifting", date: "2026-12-10" }] });
        expect(withTier(level, "Steady", "2026-12-10")).toBeNull();
        expect(withTier(undefined, "", "2026-12-10")).toBeNull();
    });
});

describe("not reviewed", () => {
    it("counts no tier, or a tier set more than 182 days ago", () => {
        const rows = livingPeople([family("a", ["none", "old", "edge", "fresh", "undated"].map(id => person(id)), {
            levels: {
                old: { tier: "Steady", tierDate: "2026-06-06" },
                edge: { tier: "Steady", tierDate: "2026-06-07" }, // exactly 182 days: still reviewed
                fresh: { tier: "Steady", tierDate: "2026-11-01" },
                undated: { tier: "Steady" } // a tier with no date isn't counted
            }
        })]);
        expect(notReviewed(rows, TODAY).map(r => r.person.id)).toEqual(["none", "old"]);
    });
});

describe("call list", () => {
    const level = (tier: PersonLevel["tier"], changed: string, tierDate = changed): PersonLevel =>
        ({ tier, tierDate, tierHistory: [{ tier: "Steady", date: "2025-01-01" }, { tier, date: changed }] });

    it("lists people recently moved to Drifting or Disconnected, newest first", () => {
        const rows = livingPeople([family("a", ["d1", "d2", "edge", "old", "steady", "nohist"].map(id => person(id)), {
            levels: {
                d1: level("Drifting", "2026-11-01"),
                d2: level("Disconnected", "2026-12-01"),
                edge: level("Drifting", "2026-10-07"), // exactly 60 days: included
                old: level("Drifting", "2026-10-06"),
                steady: level("Steady", "2026-12-01"),
                nohist: { tier: "Drifting", tierDate: "2026-12-01" }
            }
        })]);
        expect(callList(rows, TODAY).map(r => r.person.id)).toEqual(["d2", "d1", "edge"]);
    });

    it("keeps the top 10", () => {
        const ids = Array.from({ length: 12 }, (_, i) => `p${i}`);
        const levels = Object.fromEntries(ids.map((id, i) => [id, level("Drifting", addDays(TODAY, -i))]));
        const rows = livingPeople([family("a", ids.map(id => person(id)), { levels })]);
        expect(callList(rows, TODAY).map(r => r.person.id)).toEqual(ids.slice(0, 10));
    });
});

describe("follow-ups", () => {
    const families = [
        family("a", [person("a1")], {
            visits: [
                { followUp: true, followUpDate: "2026-12-20" },
                { followUp: true }, // no date: last
                { followUp: true, followUpDate: "2026-12-01" },
                { followUp: true, followUpDate: "2026-11-01", done: true },
                { followUp: false }
            ]
        }),
        family("z", [person("z1")], { household: { archived: true }, visits: [{ followUp: true, followUpDate: "2026-01-01" }] })
    ];

    it("lists open follow-ups by date, undated last, skipping archived families", () => {
        expect(openFollowUps(families).map(r => r.visit.followUpDate ?? "none")).toEqual(["2026-12-01", "2026-12-20", "none"]);
    });

    it("marks only dates before today as overdue", () => {
        const visit = (followUpDate?: string) => ({ id: "v", date: TODAY, type: "Other" as const, loggedBy: "", followUpDate });
        expect(isOverdue(visit("2026-12-05"), TODAY)).toBe(true);
        expect(isOverdue(visit(TODAY), TODAY)).toBe(false);
        expect(isOverdue(visit(), TODAY)).toBe(false);
    });
});

describe("not visited in 12 months", () => {
    it("lists families never visited or last visited over 365 days ago, oldest first", () => {
        const families = [
            family("recent", [person("r")], { visits: [{ date: "2025-01-01" }, { date: "2026-06-01" }] }),
            family("old", [person("o")], { visits: [{ date: "2025-12-05" }] }),
            family("edge", [person("e")], { visits: [{ date: "2025-12-06" }] }), // exactly 365 days: visited
            family("never", [person("n")]),
            family("reposed", [person("x", { status: "reposed" })]),
            family("archived", [person("y")], { household: { archived: true } })
        ];
        expect(unvisited(families, TODAY).map(f => f.household.id)).toEqual(["never", "old"]);
        expect(lastVisit(families[0].visits)).toBe("2026-06-01");
    });
});

describe("recent visits", () => {
    it("lists visits newest first", () => {
        const families = [family("a", [person("a1")], { visits: [{ date: "2026-01-01" }, { date: "2026-03-01" }] }),
            family("b", [person("b1")], { visits: [{ date: "2026-02-01" }] })];
        expect(recentVisits(families).map(r => r.visit.date)).toEqual(["2026-03-01", "2026-02-01", "2026-01-01"]);
        expect(recentVisits(families, 1)).toHaveLength(1);
    });
});

describe("birthdays", () => {
    it("lists living people with a birthday in the next 30 days, today included", () => {
        const families = [family("a", [
            person("today", { dob: "1990-12-06" }),
            person("soon", { dob: "2010-12-20" }),
            person("edge", { dob: "2000-01-05" }), // 30 days away, next year
            person("late", { dob: "2000-01-06" }), // 31 days away
            person("past", { dob: "2000-12-05" }), // yesterday: next year
            person("noyear", { bmonth: 11, bday: 10 }), // 0-based month: December
            person("reposed", { dob: "1950-12-07", status: "reposed" }),
            person("unknown")
        ])];
        const rows = upcomingBirthdays(families, TODAY);
        expect(rows.map(r => [r.person.id, r.date, r.turning])).toEqual([
            ["today", "2026-12-06", 36],
            ["noyear", "2026-12-10", null],
            ["soon", "2026-12-20", 16],
            ["edge", "2027-01-05", 27]
        ]);
    });

    it("puts a Feb 29 birthday on Mar 1 in other years", () => {
        const rows = upcomingBirthdays([family("a", [person("leap", { dob: "2004-02-29" })])], "2027-02-15");
        expect(rows.map(r => r.date)).toEqual(["2027-03-01"]);
    });
});
