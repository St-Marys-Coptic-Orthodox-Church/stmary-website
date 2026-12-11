import { expect, test } from "vitest";
import { applyRequest, changesAddress, checkValues, currentFor } from "./requests";
import type { Household } from "./types";

// A made-up family.
const family: Household = {
    id: "f1", street: "1 Old St", city: "Palatine", state: "IL", zip: "60067", lat: 42.1, lng: -88.1, people: [
        { id: "p1", first: "Test", last: "Person", phone: "(630) 555-0100", rank: "Deacon" },
        { id: "p2", first: "Other", last: "Person", phone: "(630) 555-0101" }]
};

test("approving a phone changes only that person's phone", () => {
    const patch = applyRequest(family, "p1", { phone: "(630) 555-0199" }, { phone: "(630) 555-0100" });
    expect(patch).toEqual({ people: [{ ...family.people![0], phone: "(630) 555-0199" }, family.people![1]] });
});

test("approving an address changes the family's, and moves the map pin off the old house", () => {
    const values = { street: "2 New St", city: "Chicago", state: "IL", zip: "60601" };
    const patch = applyRequest(family, "p1", values, currentFor(family, "p1", values)!);
    expect(patch).toMatchObject({ ...values, geoPrecision: "zip" });
    expect(patch.lat).not.toBe(42.1);
    expect(patch).not.toHaveProperty("people");
});

test("a newer edit is never overwritten unnoticed", () => {
    expect(() => applyRequest(family, "p1", { phone: "(630) 555-0199" }, { phone: "(630) 555-0000" })).toThrow(/changed while/);
    expect(() => applyRequest(family, "gone", { phone: "(630) 555-0199" }, { phone: "" })).toThrow(/no longer/);
    expect(currentFor(undefined, "p1", { phone: "x" })).toBeNull();
    expect(currentFor(family, "p1", { email: "a@example.com" })).toEqual({ email: "" });
});

test("edited values are tidied and checked", () => {
    expect(checkValues({ phone: "630.555.0199", email: " A@Example.com " })).toEqual({ phone: "(630) 555-0199", email: "a@example.com" });
    expect(checkValues({ phone: "" })).toEqual({ phone: "" });
    expect(() => checkValues({ phone: "555-0199" })).toThrow();
    expect(() => checkValues({ email: "nope" })).toThrow();
    expect(() => checkValues({ street: " ", city: "Chicago", state: "IL", zip: "60601" })).toThrow();
    expect(changesAddress({ phone: "" })).toBe(false);
    expect(changesAddress({ street: "2 New St" })).toBe(true);
});
