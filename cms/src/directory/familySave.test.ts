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

describe("saving a family that changed on the website meanwhile", () => {
    const opened = [p("a", { relation: "head", phone: "111" }), p("b", { relation: "daughter" })];

    test("a member who linked while the form was open stays linked", () => {
        const stored = [{ ...opened[0] }, { ...opened[1], uid: "acct-sarah" }];
        const form = [{ ...opened[0], phone: "222" }, { ...opened[1] }]; // clergy changed only the phone
        const { people } = prepareFamilySave(form, opened, DAY, newId, stored);
        expect(people[1].uid).toBe("acct-sarah");
        expect(people[0].phone).toBe("222");
    });

    test("a field both changed keeps the clergy's edit; a field only the member changed keeps theirs", () => {
        const stored = [{ ...opened[0], phone: "333", occupation: "Teacher" }, opened[1]];
        const form = [{ ...opened[0], phone: "222" }, opened[1]];
        const { people } = prepareFamilySave(form, opened, DAY, newId, stored);
        expect(people[0]).toMatchObject({ phone: "222", occupation: "Teacher" });
    });

    test("a child added on the website stays; someone clergy removed stays removed", () => {
        const stored = [...opened, p("c", { relation: "son", status: "active" })];
        const form = [opened[0]]; // clergy removed b
        const ids = prepareFamilySave(form, opened, DAY, newId, stored).people.map(x => x.id);
        expect(ids).toEqual(["a", "c"]);
    });

    test("a member who unlinked meanwhile isn't linked again by the old form", () => {
        const linked = [{ ...opened[0], uid: "acct-1" }];
        const { people } = prepareFamilySave(linked, linked, DAY, newId, [{ ...opened[0] }]);
        expect(people[0].uid).toBeUndefined();
    });
});
