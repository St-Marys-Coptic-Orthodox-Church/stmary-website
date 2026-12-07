import { describe, expect, test } from "vitest";
import type { Household } from "./types";
import { normalize, searchFamilies, searchTextOf } from "./familySearch";
import { familyName } from "./helpers";

const fam = (id: string, people: Household["people"]): Household => ({ id, people });
const families = [
    fam("h1", [{ id: "a", first: "Mina", last: "Sample", relation: "head" }, { id: "b", first: "Sarah", last: "Sample", relation: "daughter" }]),
    fam("h2", [{ id: "c", first: "Sarah", last: "Example", relation: "head", nickname: "Sally" }]),
    fam("h3", [{ id: "d", first: "Peter", last: "Mina", relation: "head", copticName: "Bishoy" }]),
    fam("h4", [{ id: "e", first: "Chloé", last: "D'Angelo", relation: "head" }])
];
const index = families.map(h => ({ id: h.id, text: searchTextOf(h), family: normalize(familyName(h)) }));

describe("family search", () => {
    test("finds a family by anyone's first name", () => {
        expect(searchFamilies(index, "sarah")).toEqual(["h2", "h1"]);
    });

    test("every word must match, so first + last narrows it", () => {
        expect(searchFamilies(index, "sarah sample")).toEqual(["h1"]);
    });

    test("family-name matches come first", () => {
        expect(searchFamilies(index, "mina")).toEqual(["h3", "h1"]);
    });

    test("nicknames, Coptic names, partial words, accents and apostrophes", () => {
        expect(searchFamilies(index, "sal")).toEqual(["h2"]);
        expect(searchFamilies(index, "bishoy")).toEqual(["h3"]);
        expect(searchFamilies(index, "chloe dangelo")).toEqual(["h4"]);
    });

    test("an empty or unmatched search finds nothing", () => {
        expect(searchFamilies(index, "  ")).toEqual([]);
        expect(searchFamilies(index, "zzz")).toEqual([]);
    });
});
