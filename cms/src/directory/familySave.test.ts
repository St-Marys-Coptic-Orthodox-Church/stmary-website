// Tests for what the CMS saves when clergy save a family. Made-up people only.
import { describe, expect, test } from "vitest";
import type { Person } from "./types";
import { prepareFamilySave } from "./familySave";

const DAY = "2026-12-07";
let n = 0;
const newId = () => `new${++n}`;
const p = (id: string, extra: Partial<Person> = {}): Person => ({ id, first: id, last: "Sample", ...extra });

describe("saving a family", () => {
    test("new people get an id, status active, and a first history entry", () => {
        n = 0;
        const { people } = prepareFamilySave([p("", { first: "New" })], [], DAY, newId);
        expect(people[0]).toMatchObject({ id: "new1", status: "active", statusHistory: [{ status: "active", date: DAY }] });
    });

    test("a status change is added to the history once", () => {
        const before = [p("a", { status: "active", statusHistory: [{ status: "active", date: "2020-01-01" }] })];
        const changed = [{ ...before[0], status: "moved" as const }];
        const { people } = prepareFamilySave(changed, before, DAY, newId);
        expect(people[0].statusHistory).toEqual([{ status: "active", date: "2020-01-01" }, { status: "moved", date: DAY }]);
        // Saving again without previous values (e.g. a retry) adds nothing more.
        expect(prepareFamilySave(people, undefined, DAY, newId).people[0].statusHistory).toHaveLength(2);
    });

    test("an unchanged person is left as is", () => {
        const before = [p("a", { status: "active", statusHistory: [{ status: "active", date: "2020-01-01" }], uid: "acct-1" })];
        expect(prepareFamilySave(before, before, DAY, newId).people).toEqual(before);
    });

    test("the family name follows the head", () => {
        const people = [p("k", { last: "Kid", relation: "son" }), p("h", { last: "Head", relation: "head" })];
        expect(prepareFamilySave(people, people, DAY, newId).familyName).toBe("Head");
        expect(prepareFamilySave([], [], DAY, newId).familyName).toBe("Family");
    });
});
