import { describe, expect, it } from "vitest";
import type { Household } from "./types";
import { birthdayDocId, birthdayItems, birthdaySendAt, draftFor, normBirthday, prefsOf, recipientFor, tierOf } from "./birthdayTexts";
import { textState } from "./texts";

const today = new Date("2026-12-10T09:00:00");
const h: Household = {
    id: "h1",
    people: [
        { id: "dad", first: "Test", last: "Parent", relation: "head", phone: "(630) 555-0100", dob: "1980-12-20" },
        { id: "mom", first: "Other", last: "Parent", relation: "spouse", phone: "(630) 555-0101" },
        { id: "kid", first: "Small", last: "Parent", relation: "son", dob: "2020-12-12", phone: "(630) 555-0102" },
        { id: "teen", first: "Older", nickname: "Ollie", last: "Parent", relation: "daughter", dob: "2011-12-15", phone: "6305550103" },
        { id: "teen2", first: "Phoneless", last: "Parent", relation: "son", dob: "2012-12-16" },
        { id: "grandpa", first: "No", last: "Phone", relation: "grandfather", bmonth: 11, bday: 11 },
        { id: "gone", first: "Was", last: "Here", relation: "other", dob: "1950-12-11", status: "reposed" }
    ]
};
const p = (id: string) => h.people!.find(x => x.id === id)!;

describe("recipientFor", () => {
    it("texts adults and teens with phones directly", () => {
        expect(recipientFor(p("dad"), h, today)).toMatchObject({ kind: "self", personId: "dad" });
        expect(recipientFor(p("teen"), h, today)).toMatchObject({ kind: "self", personId: "teen" });
    });

    it("wishes young children and phoneless teens through the head of the family", () => {
        expect(recipientFor(p("kid"), h, today)).toMatchObject({ kind: "parent", personId: "dad" });
        expect(recipientFor(p("teen2"), h, today)).toMatchObject({ kind: "parent", personId: "dad" });
    });

    it("falls back to the spouse when the head has no phone or is listed after the spouse", () => {
        const spouseFirst: Household = {
            id: "h2",
            people: [
                { id: "mom", first: "Other", last: "Parent", relation: "spouse", phone: "(630) 555-0101" },
                { id: "dad", first: "Test", last: "Parent", relation: "head", phone: "(630) 555-0100" },
                { id: "kid", first: "Small", last: "Parent", relation: "son", dob: "2020-12-12" }
            ]
        };
        expect(recipientFor(spouseFirst.people![2], spouseFirst, today)).toMatchObject({ kind: "parent", personId: "dad" });

        const headPhoneless: Household = {
            id: "h3",
            people: [
                { id: "dad", first: "Test", last: "Parent", relation: "head" },
                { id: "mom", first: "Other", last: "Parent", relation: "spouse", phone: "(630) 555-0101" },
                { id: "kid", first: "Small", last: "Parent", relation: "son", dob: "2020-12-12" }
            ]
        };
        expect(recipientFor(headPhoneless.people![2], headPhoneless, today)).toMatchObject({ kind: "parent", personId: "mom" });
    });

    it("routes unknown-age minors through a parent when available, falling back to their own phone", () => {
        const withParents: Household = {
            id: "h4",
            people: [
                { id: "dad", first: "Test", last: "Parent", relation: "head", phone: "(630) 555-0100" },
                { id: "minor", first: "Unknown", last: "Age", relation: "son", ageGroup: "Under 18", phone: "(630) 555-0199" }
            ]
        };
        expect(recipientFor(withParents.people![1], withParents, today)).toMatchObject({ kind: "parent", personId: "dad" });

        const noParentPhone: Household = {
            id: "h5",
            people: [
                { id: "dad", first: "Test", last: "Parent", relation: "head" },
                { id: "minor", first: "Unknown", last: "Age", relation: "son", ageGroup: "Under 18", phone: "(630) 555-0199" },
                { id: "young", first: "Known", last: "Young", relation: "son", dob: "2020-12-12", phone: "(630) 555-0198" }
            ]
        };
        expect(recipientFor(noParentPhone.people![1], noParentPhone, today)).toMatchObject({ kind: "self", personId: "minor" });
        // Known under-13 still does not fall back to their own phone when no parent has a phone.
        expect(recipientFor(noParentPhone.people![2], noParentPhone, today)).toBeNull();
    });

    it("skips adults with no phone", () => {
        expect(recipientFor(p("grandpa"), h, today)).toBeNull();
    });
});

describe("birthdayItems", () => {
    const items = birthdayItems([h], [
        { id: "c1", name: "Friend Example", phone: "6305550199", birthday: "12-13" },
        { id: "c2", name: "Far Example", phone: "6305550198", birthday: "1990-03-01" }
    ], today, 30);

    it("lists living people and contacts in range, soonest first, with ages", () => {
        expect(items.map(i => i.key)).toEqual(["p:h1:grandpa", "p:h1:kid", "c:c1", "p:h1:teen", "p:h1:teen2", "p:h1:dad"]);
        expect(items.find(i => i.key === "p:h1:dad")).toMatchObject({ date: "2026-12-20", turning: 46 });
        expect(items.find(i => i.key === "p:h1:teen")?.first).toBe("Ollie");
    });

    it("a child starts from the parent's tier unless given its own", () => {
        const kid = items.find(i => i.key === "p:h1:kid")!;
        expect(tierOf(kid, { "p:h1:dad": 1 })).toBe(1);
        expect(tierOf(kid, { "p:h1:dad": 1, "p:h1:kid": 4 })).toBe(4);
    });

    it("evaluates recipient age on the upcoming birthday date (turning 13 and turning 18)", () => {
        const boundary: Household = {
            id: "hb",
            people: [
                { id: "dad", first: "Test", last: "Parent", relation: "head", phone: "(630) 555-0100" },
                { id: "t13", first: "Turning", last: "Thirteen", relation: "son", dob: "2013-12-15", phone: "(630) 555-0155" },
                { id: "t18", first: "Turning", last: "Eighteen", relation: "daughter", dob: "2008-12-16" }
            ]
        };
        const out = birthdayItems([boundary], [], today, 30);
        expect(out.find(i => i.key === "p:hb:t13")?.recipient).toMatchObject({ kind: "self", personId: "t13" });
        expect(out.find(i => i.key === "p:hb:t13")?.parentKey).toBeUndefined();
        expect(out.find(i => i.key === "p:hb:t18")?.recipient).toBeNull();
    });

    it("rolls into next year, handles January (bmonth 0) and Feb 29 in leap and non-leap years", () => {
        const jan: Household = {
            id: "hj",
            people: [{ id: "j1", first: "Jan", last: "Person", relation: "head", phone: "6305550111", bmonth: 0, bday: 2 }]
        };
        expect(birthdayItems([jan], [{ id: "c", name: "Jan Example", phone: "6305550197", birthday: "01-02" }], today, 30)
            .map(i => [i.key, i.date])).toEqual([["c:c", "2027-01-02"], ["p:hj:j1", "2027-01-02"]]);

        const leap: Household = {
            id: "hl",
            people: [{ id: "lp", first: "Leap", last: "Day", relation: "head", phone: "6305550112", dob: "2004-02-29" }]
        };
        expect(birthdayItems([leap], [], new Date("2027-02-15T09:00:00"), 30)[0]).toMatchObject({ date: "2027-03-01", turning: 23 });
        expect(birthdayItems([leap], [], new Date("2028-02-15T09:00:00"), 30)[0]).toMatchObject({ date: "2028-02-29", turning: 24 });
    });

    it("ignores malformed dates, NaN month/day, and non-string contact fields", () => {
        const bad: Household = {
            id: "hbad",
            people: [
                { id: "nan", first: "Bad", last: "Month", relation: "head", bmonth: "abc" as unknown as number, bday: 5 },
                { id: "oob", first: "Out", last: "Range", relation: "head", bmonth: 12, bday: 1 }
            ]
        };
        const out = birthdayItems([bad], [
            { id: "cbad1", name: "Zero Month", phone: "6305550199", birthday: "00-01" },
            { id: "cbad2", name: "Feb 31", phone: "6305550199", birthday: "02-31" },
            { id: "cbad3", name: "No Bday", phone: "6305550199", birthday: null as unknown as string }
        ], today, 60);
        expect(out).toEqual([]);
    });
});

it("drafts from the tier's template, the child one for parents, returns empty for skip, and avoids $ / re-substitution quirks", () => {
    const prefs = prefsOf({ templates: { close: "Hi {first}!", casual: "", distant: "Dear {first}. {signature}", child: "For {first}. {signature}" } }, "Fr. $& Test");
    const items = birthdayItems([h], [], today, 30);
    const dad = items.find(i => i.key === "p:h1:dad")!;
    expect(draftFor(dad, 1, prefs)).toBe("Hi Test!");
    expect(draftFor(dad, 3, prefs)).toBe("Dear Test. Fr. $& Test");
    expect(draftFor(dad, 4, prefs)).toBe("");
    expect(draftFor(items.find(i => i.key === "p:h1:kid")!, 1, prefs)).toBe("For Small. Fr. $& Test");
    expect(draftFor(items.find(i => i.key === "p:h1:kid")!, 4, prefs)).toBe("");
    expect(draftFor({ ...dad, first: "{signature}" }, 3, prefs)).toBe("Dear {signature}. Fr. $& Test");
});

it("sanitizes malformed prefs defensively", () => {
    const pBad = prefsOf({
        sendTime: "29:59",
        templates: { close: null as unknown as string, casual: 123 as unknown as string, distant: "Ok", child: "" },
        tiers: { "p:h1:dad": 1, bad: 99 as unknown as 1 },
        contacts: [{ id: "ok", name: "Good", phone: "6305550100", birthday: "12-12" }, { id: "bad" } as unknown as { id: string; name: string; phone: string; birthday: string }]
    }, "Fr. Default");
    expect(pBad.sendTime).toBe("08:00");
    expect(pBad.templates.close).toContain("{first}");
    expect(pBad.templates.casual).toContain("{first}");
    expect(pBad.templates.distant).toBe("Ok");
    expect(pBad.templates.child).toBe("");
    expect(pBad.tiers).toEqual({ "p:h1:dad": 1 });
    expect(pBad.contacts).toHaveLength(1);
});

it("clamps past same-day birthday send times to now so they are due instead of late", () => {
    const afternoon = new Date("2026-12-10T15:00:00");
    const sameDay = birthdaySendAt("2026-12-10", "08:00", afternoon);
    expect(sameDay.getTime()).toBe(afternoon.getTime());
    expect(textState({ status: "scheduled", sendAt: sameDay }, afternoon)).toBe("due");

    const future = birthdaySendAt("2026-12-11", "08:00", afternoon);
    expect(future.getTime()).toBe(new Date("2026-12-11T08:00:00").getTime());
    expect(textState({ status: "scheduled", sendAt: future }, afternoon)).toBe("upcoming");
});

it("builds deterministic doc ids scoped by owner and birthday key", async () => {
    const a = await birthdayDocId("Priest@Example.com", "p:h1:dad|2026-12-20");
    const b = await birthdayDocId("priest@example.com", "p:h1:dad|2026-12-20");
    const c = await birthdayDocId("other@example.com", "p:h1:dad|2026-12-20");
    expect(a).toBe(b);
    expect(a).not.toBe(c);
    expect(a).toMatch(/^bday_[0-9a-f]{64}$/);
});

it("reads birthdays with or without a year and rejects out-of-range years", () => {
    expect(normBirthday("3/14")).toBe("03-14");
    expect(normBirthday("3/14/1985")).toBe("1985-03-14");
    expect(normBirthday("1985-3-4")).toBe("1985-03-04");
    expect(normBirthday("2/30")).toBe("");
    expect(normBirthday("2/29")).toBe("02-29");
    expect(normBirthday("1985-02-29")).toBe("");
    expect(normBirthday("0000-03-14")).toBe("");
    expect(normBirthday("0004-02-29")).toBe("");
    expect(normBirthday("9999-03-14")).toBe("");
    expect(normBirthday("March 3")).toBe("");
});
