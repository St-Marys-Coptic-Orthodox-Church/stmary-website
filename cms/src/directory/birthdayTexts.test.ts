import { describe, expect, it } from "vitest";
import type { Household } from "./types";
import { birthdayItems, draftFor, normBirthday, prefsOf, recipientFor, tierOf } from "./birthdayTexts";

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

    it("rolls into next year", () => {
        expect(birthdayItems([h], [{ id: "c", name: "Jan Example", phone: "6305550197", birthday: "01-02" }], today, 30)
            .find(i => i.key === "c:c")?.date).toBe("2027-01-02");
    });
});

it("drafts from the tier's template, the child one for parents", () => {
    const prefs = prefsOf({ templates: { close: "Hi {first}!", casual: "", distant: "Dear {first}. {signature}", child: "For {first}. {signature}" } }, "Fr. Test");
    const items = birthdayItems([h], [], today, 30);
    const dad = items.find(i => i.key === "p:h1:dad")!;
    expect(draftFor(dad, 1, prefs)).toBe("Hi Test!");
    expect(draftFor(dad, 3, prefs)).toBe("Dear Test. Fr. Test");
    expect(draftFor(items.find(i => i.key === "p:h1:kid")!, 1, prefs)).toBe("For Small. Fr. Test");
});

it("reads birthdays with or without a year", () => {
    expect(normBirthday("3/14")).toBe("03-14");
    expect(normBirthday("3/14/1985")).toBe("1985-03-14");
    expect(normBirthday("1985-3-4")).toBe("1985-03-04");
    expect(normBirthday("2/30")).toBe("");
    expect(normBirthday("2/29")).toBe("02-29");
    expect(normBirthday("March 3")).toBe("");
});
