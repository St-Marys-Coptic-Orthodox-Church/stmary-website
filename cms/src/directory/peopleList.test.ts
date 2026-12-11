import { expect, test } from "vitest";
import type { Household } from "./types";
import { ageAndGrade, emptyPeopleFilter, filterPeople } from "./peopleList";

// Made-up families.
const NOW = new Date(2026, 11, 10);
const hs: Household[] = [
    { id: "h1", city: "Palatine", people: [
        { id: "a", first: "Mina", last: "Sample", relation: "head", dob: "1980-01-01", phone: "(630) 555-0100", occupation: "Nurse", rank: "Deacon", parish: "both" },
        { id: "b", first: "Sara", last: "Sample", relation: "daughter", dob: "2017-03-01" },
        { id: "c", first: "John", last: "Sample", relation: "father", status: "reposed" }] },
    { id: "h2", archived: true, people: [{ id: "d", first: "Gone", last: "Away" }] },
    { id: "h3", people: [{ id: "e", first: "Mary", last: "Example", ageGroup: "60+" }, { id: "f", first: "Adam", last: "Example" }] }
];
const ids = (patch: Partial<typeof emptyPeopleFilter>) =>
    filterPeople(hs, { ...emptyPeopleFilter, ...patch }, { "h1:a": "Steady" }, NOW).map(r => r.p.id);

test("living people in active families, by last name; reposed people only when asked for", () => {
    expect(ids({})).toEqual(["f", "e", "a", "b"]);
    expect(ids({ status: "reposed" })).toEqual(["c"]);
});

test("search covers names, city, occupation and phone", () => {
    expect(ids({ q: "sample palatine" })).toEqual(["a", "b"]);
    expect(ids({ q: "nurse" })).toEqual(["a"]);
    expect(ids({ q: "555-01" })).toEqual(["a"]);
});

test("each filter", () => {
    expect(ids({ tier: "Steady" })).toEqual(["a"]);
    expect(ids({ tier: "unset" })).toEqual(["f", "e", "b"]);
    expect(ids({ rank: "any" })).toEqual(["a"]);
    expect(ids({ band: "60+" })).toEqual(["e"]);
    expect(ids({ band: "unknown" })).toEqual(["f"]);
    expect(ids({ grade: "4" })).toEqual(["b"]);
    expect(ids({ parish: "SMC" })).toEqual(["a"]);
});

test("age and grade text", () => {
    expect(ageAndGrade({ p: hs[0].people![1] }, NOW)).toBe("9 · 4th grade");
    expect(ageAndGrade({ p: hs[2].people![0] }, NOW)).toBe("60+");
    expect(ageAndGrade({ p: hs[2].people![1] }, NOW)).toBe("");
});
