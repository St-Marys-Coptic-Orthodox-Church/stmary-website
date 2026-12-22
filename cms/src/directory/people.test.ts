import { describe, expect, test } from "vitest";
import type { Household, Person } from "./types";
import {
    activeFamilies, addr, age, ageBand, ageRange, bdayMD, esc, famName, fmtPhone, gradeLabel, gradeNum, headOf,
    isKid, isoDay, live, norm, parishMatch, parseGrade, phoneDigits, relLabel
} from "./people";

// Made-up people only.
const NOW = new Date(2026, 11, 6, 12); // Dec 6, 2026

describe("ages and grades", () => {
    test("age counts whole years, birthday or not yet", () => {
        expect(age("2000-12-06", NOW)).toBe(26);
        expect(age("2000-12-07", NOW)).toBe(25);
        expect(age(undefined, NOW)).toBeNull();
    });

    test("grade uses the September 1 cutoff, or the override", () => {
        expect(gradeNum({ id: "a", dob: "2016-08-31" }, NOW)).toBe(5);
        expect(gradeNum({ id: "a", dob: "2016-09-02" }, NOW)).toBe(4);
        expect(gradeNum({ id: "a", dob: "1990-01-01" }, NOW)).toBeNull();
        expect(gradeNum({ id: "a", gradeOverride: "3" }, NOW)).toBe(3);
        expect(gradeLabel(-1)).toBe("Pre-K");
        expect(gradeLabel(0)).toBe("K");
        expect(gradeLabel(1)).toBe("1st");
        expect(gradeLabel(2)).toBe("2nd");
        expect(gradeLabel(3)).toBe("3rd");
        expect(gradeLabel(11)).toBe("11th");
    });

    test("a form's grade text is read as a grade, and other text falls back to the birthday", () => {
        // The choices on the JotForm directory form.
        expect(["Pre-K", "K", "1st", "2nd ", "3rd", "12th"].map(parseGrade)).toEqual([-1, 0, 1, 2, 3, 12]);
        expect(["", "Infant", "College", "13th", undefined, null].map(parseGrade)).toEqual([null, null, null, null, null, null]);
        expect([-1, 0, "3"].map(parseGrade)).toEqual([-1, 0, 3]);
        expect(gradeNum({ id: "a", gradeOverride: "5th" }, NOW)).toBe(5);
        expect(gradeNum({ id: "a", dob: "2016-08-31", gradeOverride: "College" }, NOW)).toBe(5);
    });

    test("age bands and ranges fall back to the age group", () => {
        expect(ageBand({ id: "a", dob: "1996-01-01" }, NOW)).toBe("30 to 50");
        expect(ageBand({ id: "a", ageGroup: "60+" }, NOW)).toBe("60+");
        expect(ageRange({ id: "a", ageGroup: "18 to 29" }, NOW)).toEqual([18, 29]);
        expect(ageRange({ id: "a" }, NOW)).toBeNull();
    });

    test("heads and spouses are never kids", () => {
        expect(isKid({ id: "a", relation: "head", dob: "2010-01-01" }, NOW)).toBe(false);
        expect(isKid({ id: "a", relation: "son", dob: "2010-01-01" }, NOW)).toBe(true);
        expect(isKid({ id: "a", relation: "son", ageGroup: "Under 18" }, NOW)).toBe(true);
    });

    test("birthday month and day without a year", () => {
        expect(bdayMD({ id: "a", bmonth: 2, bday: 14 })).toEqual({ m: 2, d: 14, y: null });
        expect(bdayMD({ id: "a", dob: "2001-07-04" })).toEqual({ m: 6, d: 4, y: 2001 });
        expect(bdayMD({ id: "a" })).toBeNull();
    });
});

describe("names and families", () => {
    const fam: Household = {
        id: "h1", street: "1 Test Way", city: "Sampletown", state: "IL", zip: "60108", people: [
            { id: "p1", first: "Abe", last: "Sample", relation: "son", status: "reposed" },
            { id: "p2", first: "Ben", last: "Sample", relation: "head" },
            { id: "p3", first: "Cara", last: "Sample", relation: "daughter", byMarriage: true }
        ]
    };

    test("the head is the living head of household", () => {
        expect(headOf(fam).first).toBe("Ben");
        expect(famName(fam)).toBe("Sample");
        expect(famName({})).toBe("Family");
    });

    test("in-law labels", () => {
        expect(relLabel(fam.people![2])).toBe("Daughter-in-law");
        expect(relLabel({ id: "x", relation: "spouse", byMarriage: true })).toBe("Spouse");
    });

    test("reposed and moved people aren't live", () => {
        expect(live({ id: "x", status: "moved" })).toBe(false);
        expect(live({ id: "x" })).toBe(true);
        const gone: Household = { id: "h2", people: [{ id: "q", status: "reposed" }] };
        expect(activeFamilies([fam, gone, { ...fam, id: "h3", archived: true }]).map(h => h.id)).toEqual(["h1"]);
    });

    test("one-line address", () => {
        expect(addr(fam)).toBe("1 Test Way Sampletown, IL 60108");
        expect(addr({ zip: "60108" })).toBe("60108");
    });

    test("Sunday church: 'both' counts for either", () => {
        const p: Person = { id: "x", parish: "both" };
        expect(parishMatch(p, "SMC")).toBe(true);
        expect(parishMatch(p, "both")).toBe(true);
        expect(parishMatch({ id: "y", parish: "AMC" }, "SMC")).toBe(false);
        expect(parishMatch({ id: "y" }, "unset")).toBe(true);
    });
});

describe("text helpers", () => {
    test("phone digits drop a leading 1, and ten digits are formatted", () => {
        expect(phoneDigits("+1 (630) 555-0100")).toBe("6305550100");
        expect(fmtPhone("630.555.0100")).toBe("(630) 555-0100");
        expect(fmtPhone(" 555-0100 ")).toBe("555-0100");
    });

    test("norm and esc", () => {
        expect(norm("  O'Neil-Smith ")).toBe("o neil smith");
        expect(esc("<a href=\"x\">&'</a>")).toBe("&lt;a href=&quot;x&quot;&gt;&amp;&#39;&lt;/a&gt;");
    });

    test("isoDay is local YYYY-MM-DD", () => {
        expect(isoDay(new Date(2026, 0, 5))).toBe("2026-01-05");
    });
});
