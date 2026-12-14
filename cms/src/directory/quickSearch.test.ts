import { describe, expect, test } from "vitest";
import type { Household } from "./types";
import { buildQuickIndex, dialOf, orderMembers, quickSearch } from "./quickSearch";

const fam = (id: string, extra: Partial<Household>, people: Household["people"]): Household => ({ id, ...extra, people });
const families = [
    fam("h1", { city: "Springfield" }, [
        { id: "a", first: "Mina", last: "Sample", relation: "head", phone: "(555) 010-0100" },
        { id: "b", first: "Sarah", last: "Sample", relation: "spouse", nickname: "Sally" }
    ]),
    fam("h2", { city: "Shelbyville", unlisted: true }, [{ id: "c", first: "Peter", last: "Example", relation: "head", phone: "+1 555 010 0200" }]),
    fam("h3", { city: "Springfield", archived: true }, [{ id: "d", first: "Old", last: "Archived", relation: "head" }]),
    fam("h4", { city: "Capital City" }, [
        { id: "e", first: "Anna", last: "Test", relation: "head" },
        { id: "f", first: "Gone", last: "Test", relation: "son", status: "reposed" }
    ])
];
const index = buildQuickIndex(families);
const ids = (q: string) => quickSearch(index, q).entries.map(e => e.h.id);

describe("quick directory search", () => {
    test("finds by first name, last name and nickname", () => {
        expect(ids("mina")).toEqual(["h1"]);
        expect(ids("exam")).toEqual(["h2"]);
        expect(ids("sally")).toEqual(["h1"]);
    });
    test("every word must match", () => {
        expect(ids("sarah sample")).toEqual(["h1"]);
        expect(ids("sarah example")).toEqual([]);
    });
    test("finds by phone in any format", () => {
        expect(ids("5550100100")).toEqual(["h1"]);
        expect(ids("(555) 010-0100")).toEqual(["h1"]);
        expect(ids("1-555-010-0200")).toEqual(["h2"]);
        expect(ids("010 0100")).toEqual(["h1"]);
        expect(ids("55")).toEqual([]);
    });
    test("finds by city, but never by an unlisted family's city", () => {
        expect(ids("springfield")).toEqual(["h1"]);
        expect(ids("shelby")).toEqual([]);
        expect(ids("capital")).toEqual(["h4"]);
    });
    test("leaves out archived families and reposed people", () => {
        expect(ids("archived")).toEqual([]);
        expect(ids("gone")).toEqual([]);
        expect(index.find(e => e.h.id === "h4")?.people.length).toBe(1);
    });
    test("empty search shows nothing and long results are capped", () => {
        expect(ids("  ")).toEqual([]);
        const many = buildQuickIndex(Array.from({ length: 60 }, (_, i) => fam("x" + i, {}, [{ id: "p" + i, first: "Same", last: "Name" + i, relation: "head" }])));
        const r = quickSearch(many, "same", 40);
        expect(r.entries.length).toBe(40);
        expect(r.total).toBe(60);
    });
    test("orders head and spouse first", () => {
        const ps = orderMembers([{ id: "1", relation: "son" }, { id: "2", relation: "spouse" }, { id: "3", relation: "head" }]);
        expect(ps.map(p => p.id)).toEqual(["3", "2", "1"]);
    });
    test("dial strips formatting", () => {
        expect(dialOf("(555) 010-0100")).toBe("5550100100");
        expect(dialOf("+1 555 010 0200")).toBe("+15550100200");
    });
});
