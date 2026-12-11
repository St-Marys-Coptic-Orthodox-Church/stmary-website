import { describe, expect, test } from "vitest";
import type { Outsider } from "./types";
import { householdFromOutsider, outsiderSummary, splitName, visitsFromOutsider } from "./outsiders";

// Made-up people only.
const o: Outsider = {
    id: "o1", name: "Uncle Mina Sample (Elevate)", phone: "6305550100", zip: "60108",
    events: [
        { date: "2026-09-01", type: "Communion", title: "Communion Mina", where: "Elevate" },
        { date: "2026-10-04", type: "Something old" }
    ]
};

describe("people not in the directory", () => {
    test("names are split, dropping titles, notes and a second person", () => {
        expect(splitName(o.name)).toEqual({ first: "Mina", last: "Sample" });
        expect(splitName("Mina and Sara Sample")).toEqual({ first: "Mina", last: "" });
        expect(splitName("Dr. Sara Example, son John")).toEqual({ first: "Sara", last: "Example" });
    });

    test("every saved event becomes a visit the rules accept", () => {
        const visits = visitsFromOutsider(o, "p1", "me@example.com");
        expect(visits).toHaveLength(2);
        expect(visits[0]).toMatchObject({ date: "2026-09-01", type: "Communion", personId: "p1", loggedBy: "me@example.com",
            notes: "From Google Calendar: “Communion Mina”. At Elevate." });
        expect(visits[1]).toMatchObject({ type: "Other", notes: "" });
        expect(() => visitsFromOutsider({ ...o, events: [{ type: "Communion" }] }, "p1", "me@example.com")).toThrow();
    });

    test("the new family has them as head, with a map pin from the ZIP", () => {
        const h = householdFromOutsider(o, "2026-12-10");
        expect(h).toMatchObject({ state: "IL", lat: 41.948, geoPrecision: "zip" });
        expect(h.people[0]).toMatchObject({ first: "Mina", last: "Sample", relation: "head", phone: "(630) 555-0100" });
    });

    test("summary counts communions and visits", () => {
        expect(outsiderSummary(o)).toBe("1 communion, 1 visit · last Oct 4, 2026");
        expect(outsiderSummary({ id: "x", name: "New" })).toBe("");
    });
});
