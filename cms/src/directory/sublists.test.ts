import { describe, expect, test } from "vitest";
import type { Household, Tier } from "./types";
import { livingIds, matchFilter, matching, members, phoneListBody, rosterHTML, rosterRows, usesTier } from "./sublists";

// Made-up families only.
const NOW = new Date(2026, 11, 6, 12);

const A: Household = {
    id: "a", street: "1 Elm St", city: "Sampletown", state: "IL", zip: "60108", people: [
        { id: "a1", first: "Ann", last: "Able", relation: "head", sex: "F", dob: "1980-01-01", parish: "SMC", phone: "6305550140", interests: "Choir, teaching" },
        { id: "a2", first: "Art", last: "Able", relation: "spouse", sex: "M", dob: "1979-01-01", rank: "Deacon", parish: "AMC" },
        { id: "a3", first: "Amy", last: "Able", relation: "daughter", sex: "F", dob: "2016-08-31", parish: "SMC" },
        { id: "a4", first: "Abe", last: "Able", relation: "father", status: "reposed" }
    ]
};
const B: Household = {
    id: "b", street: "2 Far Rd", zip: "60137", unlisted: true, people: [
        { id: "b1", first: "Bea", last: "Baker", relation: "head", sex: "F", ageGroup: "18 to 29", status: "visitor", phone: "6305550141" },
        { id: "b2", first: "Bob", last: "Baker", relation: "son", ageGroup: "Under 18" }
    ]
};
const X: Household = { id: "x", archived: true, people: [{ id: "x1", first: "Xa", last: "Arch" }] };
const households = [A, B, X];
const ctx = { households, now: NOW };
const ids = (f: Parameters<typeof matching>[0], c = ctx) => matching(f, c).map(m => m.p.id);

describe("matchFilter", () => {
    test("no filter: everyone living, by last name, not archived families", () => {
        expect(ids({})).toEqual(["a3", "a1", "a2", "b1", "b2"]);
    });

    test("grade, age (including age groups), sex and rank", () => {
        expect(ids({ gradeMin: 5, gradeMax: 5 })).toEqual(["a3"]);
        expect(ids({ ageMin: 20, ageMax: 30 })).toEqual(["b1"]);
        expect(ids({ sex: "M" })).toEqual(["a2"]);
        expect(ids({ rank: "any" })).toEqual(["a2"]);
        expect(ids({ rank: "Reader (Anagnostis)" })).toEqual([]);
    });

    test("status, Sunday church, interests, name or address text", () => {
        expect(ids({ status: ["visitor"] })).toEqual(["b1"]);
        expect(ids({ status: ["reposed"] })).toEqual(["a4"]);
        expect(ids({ status: ["active"] })).toEqual(["a3", "a1", "a2", "b2"]);
        expect(ids({ parish: "AMC" })).toEqual(["a2"]);
        expect(ids({ parish: "unset" })).toEqual(["b1", "b2"]);
        expect(ids({ interest: "choir" })).toEqual(["a1"]);
        expect(ids({ text: "far rd" })).toEqual(["b1", "b2"]);
    });

    test("near a family", () => {
        expect(ids({ nearHid: "a", miles: 2 })).toEqual(["a3", "a1", "a2"]);
        expect(ids({ nearHid: "a", miles: 10 })).toHaveLength(5);
    });

    test("tiers come from pastoral levels through tierOf", () => {
        const tiers: Record<string, Tier> = { "a:a1": "Drifting" };
        const tierOf = (h: string, p: string) => tiers[h + ":" + p];
        expect(ids({ tier: "Drifting" }, { ...ctx, tierOf } as typeof ctx)).toEqual(["a1"]);
        expect(ids({ tier: "unset" }, { ...ctx, tierOf } as typeof ctx)).not.toContain("a1");
        expect(usesTier({ tier: "" })).toBe(false);
        expect(usesTier({ tier: "Steady" })).toBe(true);
    });

    test("archived families never match", () => {
        expect(matchFilter({}, X.people![0], X, ctx)).toBe(false);
    });
});

describe("members", () => {
    test("auto lists follow their filter; static lists keep their ids", () => {
        expect(members({ id: "s", name: "Men", type: "auto", filter: { sex: "M" } }, ctx).map(m => m.p.id)).toEqual(["a2"]);
        expect(members({ id: "s", name: "Picked", type: "static", memberIds: ["b2", "a1", "gone"] }, ctx).map(m => m.p.id)).toEqual(["a1", "b2"]);
    });

    test("Nearby saves the living people of the families found", () => {
        expect(livingIds([A])).toEqual(["a1", "a2", "a3"]);
    });
});

describe("printed lists", () => {
    test("roster rows and page", () => {
        const ms = members({ id: "s", name: "x", type: "static", memberIds: ["a3"] }, ctx);
        expect(rosterRows(ms, NOW)).toEqual([["Name", "Age", "Grade", "Phone", "Email", "Family"], ["Amy Able", "10", "5th", "", "", "Able"]]);
        expect(rosterHTML("Kids <3>", ms, NOW)).toContain("<h1>Kids &lt;3&gt;</h1>");
    });

    test("phone list: living members, unlisted address withheld", () => {
        const html = phoneListBody(households, NOW);
        expect(html).toContain("<b>Able</b>, Ann and Art<br>1 Elm St Sampletown, IL 60108");
        expect(html).toContain("Children: Amy");
        expect(html).not.toContain("Abe");
        expect(html).toContain("<b>Baker</b>, Bea<br>Address withheld");
        expect(html).not.toContain("2 Far Rd");
        expect(html).not.toContain("Arch");
    });
});
