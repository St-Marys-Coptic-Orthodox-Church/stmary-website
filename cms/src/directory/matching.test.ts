import { describe, expect, test } from "vitest";
import type { Household, Intake, Person } from "./types";
import { findMatch, householdFromIntake, intakePeople, mergeIntake, samePerson } from "./matching";

// Made-up families only.
const H1: Household = {
    id: "h1", street: "10 Maple Ave", zip: "60108", people: [
        { id: "a", first: "Ann", last: "Example", relation: "head", dob: "1975-04-04", phone: "630-555-0120" },
        { id: "b", first: "Bo", last: "Example", relation: "son", dob: "2010-02-02" }
    ]
};
const H2: Household = {
    id: "h2", street: "20 Birch Rd", zip: "60137", people: [{ id: "c", first: "Cy", last: "Demo", relation: "head" }]
};
const ARCH: Household = { id: "h3", archived: true, street: "30 Gone St", zip: "60108", people: [{ id: "d", first: "Dee", last: "Old" }] };

describe("samePerson", () => {
    test("same name, ignoring case and punctuation", () => {
        expect(samePerson({ id: "1", first: "ann", last: "EXAMPLE" }, H1.people![0])).toBe(true);
    });
    test("same birthday plus first name, phone or email", () => {
        expect(samePerson({ id: "1", first: "Ann", last: "Married", dob: "1975-04-04" }, H1.people![0])).toBe(true);
        expect(samePerson({ id: "1", first: "Annie", last: "X", dob: "1975-04-04", phone: "+1 630 555 0120" }, H1.people![0])).toBe(true);
        expect(samePerson({ id: "1", first: "Annie", last: "X", dob: "1975-04-04" }, H1.people![0])).toBe(false);
        expect(samePerson({ id: "1", first: "Annie", last: "X", phone: "630-555-0120" }, H1.people![0])).toBe(false);
    });
});

describe("findMatch", () => {
    test("a matching person wins", () => {
        expect(findMatch({ id: "i", people: [{ id: "x", first: "Bo", last: "Example" }] }, [H2, H1])?.id).toBe("h1");
    });
    test("then the same street (and ZIP)", () => {
        expect(findMatch({ id: "i", household: { street: "20 birch rd.", zip: "60137" }, people: [{ id: "x", first: "New", last: "Person" }] }, [H1, H2])?.id).toBe("h2");
        expect(findMatch({ id: "i", household: { street: "20 Birch Rd", zip: "60108" }, people: [] }, [H1, H2])).toBeNull();
    });
    test("then the head's last name in the same ZIP", () => {
        expect(findMatch({ id: "i", household: { zip: "60137" }, people: [{ id: "x", first: "Zed", last: "Demo" }] }, [H1, H2])?.id).toBe("h2");
    });
    test("archived families never match", () => {
        expect(findMatch({ id: "i", people: [{ id: "x", first: "Dee", last: "Old" }] }, [ARCH])).toBeNull();
    });
});

describe("adding and merging", () => {
    const entry: Intake = {
        id: "i1", uid: "member-1", status: "pending",
        household: { street: "40 Cedar Ct", city: "Sampletown", state: "IL", zip: "60139", unlisted: true },
        people: [
            { id: "", first: "Eli", last: "Fresh", relation: "spouse" },
            { id: "e2", first: "Flo", last: "Fresh", relation: "head" }
        ]
    };

    test("a form's grade becomes a number, kept only when it differs from the birthday's", () => {
        const now = new Date(2026, 11, 6, 12); // the birthday below makes 5th grade
        const grade = (gradeOverride?: string) =>
            intakePeople({ id: "i", people: [{ id: "k", first: "Kid", last: "Example", dob: "2016-08-31", gradeOverride }] }, now)[0].gradeOverride;
        expect(["4th", "Pre-K"].map(grade)).toEqual([4, -1]);
        expect(["5th", "College", undefined].map(grade)).toEqual([undefined, undefined, undefined]);
    });

    test("the sender's account goes on the head", () => {
        const ps = intakePeople(entry);
        expect(ps.map(p => p.uid)).toEqual([undefined, "member-1"]);
        expect(ps[0].id).toBeTruthy();
    });

    test("someone already carrying the account keeps it, and nobody else gets it", () => {
        const ps = intakePeople({ ...entry, people: [{ id: "x", first: "G", last: "H", uid: "member-1" }, { id: "y", first: "I", last: "J", relation: "head" }] });
        expect(ps.map(p => p.uid)).toEqual(["member-1", undefined]);
    });

    test("a new family gets its address, ZIP position and people, but no id", () => {
        const h = householdFromIntake(entry);
        expect(h).not.toHaveProperty("id");
        expect(h).toMatchObject({ street: "40 Cedar Ct", zip: "60139", lat: 41.92, lng: -88.079, geoPrecision: "zip", unlisted: true, archived: false });
        expect(h.people!.find(p => p.relation === "head")?.uid).toBe("member-1");
    });

    test("a website sign-up's sender owns the new family; other entries have no owner", () => {
        expect(householdFromIntake(entry).ownerUid).toBe("member-1");
        expect(householdFromIntake({ ...entry, uid: undefined })).not.toHaveProperty("ownerUid");
    });

    test("merging makes the sender the owner only if the family has none", () => {
        const family = { id: "h", people: [{ id: "a", first: "Flo", last: "Fresh", relation: "head" as const }] };
        expect(mergeIntake(family, entry).ownerUid).toBe("member-1");
        const owned = { id: "h", ownerUid: "owner-0", people: [{ id: "a", first: "Ann", last: "Old", relation: "head" as const, uid: "owner-0" }] };
        expect(mergeIntake(owned, entry)).not.toHaveProperty("ownerUid");
        const gone = { ...owned, people: [{ ...owned.people[0], status: "moved" as const }] };
        expect(mergeIntake(gone, entry).ownerUid).toBe("member-1");
    });

    test("saved coordinates are kept, junk household fields are not", () => {
        const h = householdFromIntake({ id: "i", household: { zip: "60139", lat: 41.5, lng: -88.5, geoPrecision: "rooftop", ...({ tier: "x" } as object) } });
        expect(h).toMatchObject({ lat: 41.5, lng: -88.5, geoPrecision: "rooftop" });
        expect(h).not.toHaveProperty("tier");
        expect(householdFromIntake({ id: "i" })).toMatchObject({ lat: null, lng: null });
    });

    test("merging adds only new people; a second head becomes 'other'", () => {
        const r = mergeIntake(H1, { id: "i", people: [{ id: "n1", first: "Ann", last: "Example" }, { id: "n2", first: "Gus", last: "Example", relation: "head" }] });
        expect(r.added.map(p => [p.first, p.relation])).toEqual([["Gus", "other"]]);
        expect(r.people.map(p => p.id)).toEqual(["a", "b", "n2"]);
    });

    test("merging fills in what someone already there is missing, and replaces nothing", () => {
        const h: Household = { id: "h", people: [{ id: "a", first: "Ann", last: "Example", phone: "(630) 555-0100", occupation: "" }] };
        const form = { id: "n", first: "Ann", last: "Example", phone: "(630) 555-0199", email: "ann@example.com", occupation: "Teacher", interests: "Choir" };
        const r = mergeIntake(h, { id: "i", people: [form] });
        expect(r.people).toEqual([{ id: "a", first: "Ann", last: "Example", phone: "(630) 555-0100", email: "ann@example.com", occupation: "Teacher", interests: "Choir" }]);
        expect([r.added.length, r.filled]).toEqual([0, 1]);
        expect(mergeIntake({ ...h, people: r.people }, { id: "i", people: [form] }).filled).toBe(0);
    });

    test("merging fills in nothing when it isn't clearly the same person", () => {
        const john = { id: "n", first: "John", last: "Example", dob: "2010-03-04", email: "john@example.com" };
        const filled = (...people: Person[]) => mergeIntake({ id: "h", people }, { id: "i", people: [john] }).filled;
        const there = { id: "a", first: "John", last: "Example" };
        expect(filled(there)).toBe(1);
        expect(filled({ ...there, dob: "1975-03-04" })).toBe(0); // the father
        expect(filled({ ...there, bmonth: 6, bday: 1 })).toBe(0);
        expect(filled({ ...there, status: "reposed" })).toBe(0);
        expect(filled(there, { ...there, id: "b" })).toBe(0);
    });

    test("merging links the sender's account to the matching person already there", () => {
        const r = mergeIntake(H1, { id: "i", uid: "member-2", people: [{ id: "n1", first: "Ann", last: "Example", relation: "head" }] });
        expect(r.added).toEqual([]);
        expect(r.people[0].uid).toBe("member-2");
        const linked: Household = { ...H1, people: [{ ...H1.people![0], uid: "someone-else" }] };
        expect(mergeIntake(linked, { id: "i", uid: "member-2", people: [{ id: "n1", first: "Ann", last: "Example" }] }).people[0].uid).toBe("someone-else");
    });
});
