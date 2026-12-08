import { describe, expect, test } from "vitest";
import type { Household } from "./types";
import { cardPeople, emptyFilter, familyParishes, filterFamilies } from "./familyList";

// Made-up families only.
const NOW = new Date(2026, 11, 6, 12);

const sample: Household = {
    id: "h1", street: "1 Test Way", city: "Sampletown", state: "IL", zip: "60108", people: [
        { id: "a", first: "Ben", last: "Sample", relation: "head", phone: "630-555-0100", parish: "SMC" },
        { id: "b", first: "Cara", last: "Sample", relation: "spouse", parish: "AMC", status: "second" },
        { id: "c", first: "Dee", last: "Sample", relation: "daughter", dob: "2016-03-01" },
        { id: "d", first: "Old", last: "Sample", relation: "father", status: "reposed" }
    ]
};
const other: Household = {
    id: "h2", street: "9 Elm St", city: "Otherville", people: [
        { id: "e", first: "Abe", last: "Example", relation: "head", status: "visitor" }
    ]
};
const archived: Household = { id: "h3", archived: true, people: [{ id: "f", first: "Zed", last: "Archive", relation: "head" }] };
const all = [sample, other, archived];
const ids = (hs: Household[]) => hs.map(h => h.id);

describe("Families page filters", () => {
    test("archived families are hidden unless asked for, and the rest sort by name", () => {
        expect(ids(filterFamilies(all, emptyFilter, {}, NOW))).toEqual(["h2", "h1"]);
        expect(ids(filterFamilies(all, { ...emptyFilter, showArchived: true }, {}, NOW))).toEqual(["h3", "h2", "h1"]);
    });

    test("search matches names, address and phone digits", () => {
        const q = (text: string) => ids(filterFamilies(all, { ...emptyFilter, q: text }, {}, NOW));
        expect(q("cara")).toEqual(["h1"]);
        expect(q("elm otherville")).toEqual(["h2"]);
        expect(q("5550100")).toEqual(["h1"]);
        expect(q("nobody")).toEqual([]);
    });

    test("person filters match when anyone in the family matches", () => {
        const f = (extra: Partial<typeof emptyFilter>, tiers = {}) => ids(filterFamilies(all, { ...emptyFilter, ...extra }, tiers, NOW));
        expect(f({ status: "visitor" })).toEqual(["h2"]);
        expect(f({ status: "second" })).toEqual(["h1"]);
        expect(f({ parish: "AMC" })).toEqual(["h1"]);
        expect(f({ grade: "5" })).toEqual(["h1"]);
        expect(f({ tier: "Steady" }, { "h2:e": "Steady" })).toEqual(["h2"]);
    });
});

describe("Family cards", () => {
    test("adults come first, children after, reposed people left out", () => {
        const { adults, kids } = cardPeople(sample, NOW);
        expect(adults.map(p => p.id)).toEqual(["a", "b"]);
        expect(kids.map(p => p.id)).toEqual(["c"]);
    });

    test("Sunday churches come from current members", () => {
        expect(familyParishes(sample)).toEqual({ SMC: true, AMC: true });
        expect(familyParishes(other)).toEqual({ SMC: false, AMC: false });
    });
});
