import { describe, expect, test } from "vitest";
import type { Household, Intake } from "./types";
import {
    checkFix, claimKey, H_LISTS, healthDocId, headCandidates, healthScan, hContact, hKid, hMsg, mergeDuplicate, setFamilyParish,
    setHead, visibleLists
} from "./health";

// Made-up families only.
const NOW = new Date(2026, 11, 6, 12);

const A: Household = {
    id: "a", street: "1 Elm St", city: "Sampletown", state: "IL", zip: "60108", people: [
        { id: "ben", first: "Ben", last: "Sample", relation: "head", dob: "1980-01-01", sex: "M", parish: "SMC", phone: "6305550100", email: "ben@example.com" },
        { id: "cara", first: "Cara", last: "Sample", relation: "spouse", sex: "F", parish: "SMC", email: "cara@example.com" },
        { id: "dan", first: "Dan", last: "Sample", relation: "son", dob: "2015-05-05" }
    ]
};
const B: Household = {
    id: "b", street: "", zip: "60137", people: [
        { id: "eve", first: "Eve", last: "Tester", relation: "head", bmonth: 1, bday: 2, sex: "F", parish: "AMC", phone: "555-0100", email: "bad-email" }
    ]
};
const ARCHIVED: Household = { id: "z", archived: true, people: [{ id: "q", first: "Q", last: "Q" }] };

const count = (scan: ReturnType<typeof healthScan>) =>
    Object.fromEntries(Object.entries(scan.L).filter(([, v]) => v.length).map(([k, v]) => [k, v.length]));

describe("the 19 checks", () => {
    test("three groups, nineteen lists", () => {
        expect(H_LISTS.map(g => g[0])).toEqual(["missing", "dups", "odd"]);
        expect(H_LISTS.flatMap(g => g[2]).length).toBe(19);
    });

    test("servants don't see the intake list", () => {
        expect(visibleLists(false).flatMap(g => g[2]).map(l => l[0])).not.toContain("stale");
        expect(visibleLists(true).flatMap(g => g[2]).length).toBe(19);
    });
});

describe("healthScan", () => {
    test("completeness score, hand-counted", () => {
        // Ben 5/5, Cara 3/5 (no birthday, no phone), Dan 1/3 (kid: birthday only),
        // Eve 5/5 (month and day count as a birthday), A has an address, B doesn't.
        // (5 + 3 + 1 + 5 + 1) / (5 + 5 + 3 + 5 + 2) = 15 / 20.
        const scan = healthScan({ households: [A, B, ARCHIVED], now: NOW });
        expect(scan.score).toBe(75);
    });

    test("which lists each problem lands in", () => {
        const scan = healthScan({ households: [A, B, ARCHIVED], now: NOW });
        expect(count(scan)).toEqual({ dobAdult: 1, phone: 1, sex: 1, sunday: 1, addr: 1, phoneBad: 1, emailBad: 1 });
        expect(scan.total).toBe(7);
        expect(scan.L.phone[0].key).toBe("phone:a:cara");
        expect(scan.L.addr[0].key).toBe("addr:b");
    });

    test("an empty directory is 100% complete", () => {
        expect(healthScan({ households: [], now: NOW }).score).toBe(100);
    });

    test("dismissed items drop out; claims and 'asked' marks stay attached", () => {
        const scan = healthScan({
            households: [A, B], now: NOW, marks: {
                "phone:a:cara": { key: "phone:a:cara", state: "dismissed" },
                "sex:a:dan": { key: "sex:a:dan", state: "asked", by: "Maria", date: "2026-12-01" }
            }
        });
        expect(scan.L.phone).toHaveLength(0);
        expect(scan.L.sex[0].st?.state).toBe("asked");
    });

    test("duplicates: same name across families, shared phone, same address", () => {
        const C: Household = {
            id: "c", street: "1 Elm St Apt 2", zip: "60108", people: [
                { id: "ben2", first: "ben", last: "SAMPLE", relation: "head", dob: "1980-01-01", sex: "M", parish: "SMC", email: "b2@example.com" },
                { id: "fay", first: "Fay", last: "Other", relation: "spouse", sex: "F", parish: "SMC", phone: "(630) 555-0100", email: "fay@example.com", dob: "1981-01-01" }
            ]
        };
        const scan = healthScan({ households: [A, C], now: NOW });
        expect(scan.L.dupPerson.map(i => i.detail)).toEqual(["Same name"]);
        expect(scan.L.dupPerson[0].key).toBe("dupPerson:a:ben|c:ben2");
        expect(scan.L.dupContact.map(i => i.detail)).toEqual(["Same phone: 6305550100"]);
        expect(scan.L.dupAddr.map(i => i.key)).toEqual(["dupAddr:a|c"]);
    });

    test("questionable data", () => {
        const H: Household = {
            id: "h", street: "9 Main", zip: "99999", people: [
                { id: "p1", first: "Old", last: "Timer", relation: "head", dob: "1900-01-01", sex: "M", parish: "SMC", phone: "6305550101", email: "o@example.com" },
                { id: "p2", first: "Kid", last: "Timer", relation: "son", dob: "2012-01-01", sex: "M", parish: "SMC", occupation: "Pilot" },
                { id: "p3", first: "TEST", last: "USER", relation: "other", dob: "1990-01-01", sex: "F", parish: "SMC", phone: "6305550102", email: "t@example.com" },
            ]
        };
        const G: Household = {
            id: "g", street: "8 Main", zip: "60108", people: [
                { id: "g1", first: "Pat", last: "Close", relation: "head", dob: "1990-01-01", sex: "M", parish: "SMC", phone: "6305550104", email: "p@example.com" },
                { id: "p4", first: "Young", last: "Close", relation: "daughter", dob: "2000-01-01", sex: "F", parish: "SMC", phone: "6305550103", email: "y@example.com" }
            ]
        };
        const scan = healthScan({ households: [H, G], now: NOW });
        expect(scan.L.ageBad.map(i => i.p?.id)).toEqual(["p1"]);
        expect(scan.L.zipBad.map(i => i.detail)).toEqual(["ZIP 99999"]);
        expect(scan.L.roleOdd.map(i => i.p?.id)).toEqual(["p2"]);
        expect(scan.L.junk.map(i => i.p?.id)).toEqual(["p3"]);
        expect(scan.L.gap.map(i => i.p?.id)).toEqual(["p4"]);
    });

    test("intake forms waiting over 30 days", () => {
        const intake: Intake[] = [
            { id: "old", status: "pending", receivedAt: "2026-10-01T10:00:00Z", people: [{ id: "x", first: "Gil", last: "New" }] },
            { id: "recent", status: "pending", receivedAt: "2026-11-30T10:00:00Z" },
            { id: "done", status: "added", receivedAt: "2026-01-01T10:00:00Z" }
        ];
        const scan = healthScan({ households: [], intake, now: NOW });
        expect(scan.L.stale.map(i => i.key)).toEqual(["stale:old"]);
        expect(scan.L.stale[0].detail).toMatch(/^Gil New, received /);
    });

    test("items with someone to text come first, claimed ones last", () => {
        const H: Household = {
            id: "s", street: "2 Oak", zip: "60108", people: [
                { id: "n1", first: "Nora", last: "Quiet", relation: "head", sex: "F", parish: "SMC" },
                { id: "n2", first: "Omar", last: "Quiet", relation: "spouse", sex: "M", parish: "SMC", phone: "6305550109" }
            ]
        };
        const scan = healthScan({ households: [H], now: NOW, marks: { "dobAdult:s:n2": { key: "dobAdult:s:n2", state: "asked" } } });
        expect(scan.L.dobAdult.map(i => i.p?.id)).toEqual(["n1", "n2"]);
    });
});

describe("messages", () => {
    test("the contact is the head when the person has no phone", () => {
        const scan = healthScan({ households: [A], now: NOW });
        const it = scan.L.dobAdult[0];
        expect(hContact(it, NOW).first).toBe("Ben");
        expect(hMsg(it, scan, "Maria", NOW)).toBe(
            "Hi Ben, this is Maria from St. Mary’s. We’re updating our church directory. Could you send Cara’s birthday and Cara’s phone number? Thank you and God bless!");
    });

    test("says 'your' when asking the contact about themselves", () => {
        const H: Household = { id: "m", street: "3 Pine", zip: "60108", people: [
            { id: "m1", first: "Mo", last: "Self", relation: "head", sex: "M", parish: "SMC", phone: "6305550110" }] };
        const scan = healthScan({ households: [H], now: NOW });
        expect(hMsg(scan.L.dobAdult[0], scan, "", NOW)).toContain("this is a servant from St. Mary’s");
        expect(hMsg(scan.L.dobAdult[0], scan, "", NOW)).toContain("Could you send your birthday and your email?");
    });

    test("kid rules: relation and grade count when there's no birthday", () => {
        expect(hKid({ id: "k", relation: "grandson" }, NOW)).toBe(true);
        expect(hKid({ id: "k", relation: "other", gradeOverride: 4 }, NOW)).toBe(true);
        expect(hKid({ id: "k", relation: "spouse" }, NOW)).toBe(false);
    });
});

describe("choosing a new head", () => {
    const head = { id: "a", relation: "head" as const }, son = { id: "", relation: "son" as const };
    test("needed only when the head reposed or moved away and others remain", () => {
        expect(headCandidates([{ ...head, status: "reposed" }, son, { id: "c", status: "moved" }])).toEqual([1]);
        expect(headCandidates([{ ...head, status: "moved" }])).toEqual([]);
        expect(headCandidates([head, son])).toEqual([]);
        expect(headCandidates([son])).toEqual([]);
    });
});

describe("fixes", () => {
    test("checkFix tidies phones and refuses bad values", () => {
        expect(checkFix("phone", "630 555 0199")).toEqual({ value: "(630) 555-0199" });
        expect(checkFix("phone", "555-0199")).toEqual({ error: "Phone numbers need 10 digits." });
        expect(checkFix("email", "nope")).toHaveProperty("error");
        expect(checkFix("email", " a@example.com ")).toEqual({ value: "a@example.com" });
        expect(checkFix("dob", "")).toHaveProperty("error");
        expect(checkFix("dob", "2001-02-03")).toEqual({ value: "2001-02-03" });
        expect(checkFix("sex", "X")).toHaveProperty("error");
    });

    test("Sunday church is set for everyone still living in the family", () => {
        const ps = setFamilyParish([{ id: "1" }, { id: "2", status: "reposed" }], "AMC");
        expect(ps.map(p => p.parish)).toEqual(["AMC", undefined]);
    });

    test("making someone head demotes the old head", () => {
        expect(setHead([{ id: "1", relation: "head" }, { id: "2", relation: "son" }], "2").map(p => p.relation)).toEqual(["other", "head"]);
    });

    test("merging a duplicate copies missing details and archives an emptied family", () => {
        const K: Household = { id: "k", people: [{ id: "k1", first: "Al", last: "Dup", phone: "6305550111" }] };
        const D: Household = { id: "d", people: [{ id: "d1", first: "Al", last: "Dup", dob: "1990-01-01", uid: "u1", phone: "999" }] };
        const out = mergeDuplicate(K, "k1", D, "d1");
        expect(out[0]).toEqual({ hid: "k", people: [{ id: "k1", first: "Al", last: "Dup", phone: "6305550111", dob: "1990-01-01", uid: "u1" }] });
        expect(out[1]).toEqual({ hid: "d", people: [], archived: true });
        const same: Household = { id: "s", people: [{ id: "a", first: "X" }, { id: "b", first: "X", sex: "F" }] };
        expect(mergeDuplicate(same, "a", same, "b")).toEqual([{ hid: "s", people: [{ id: "a", first: "X", sex: "F" }] }]);
    });
});

test("health doc ids match the old app's", () => {
    expect(healthDocId("dupPerson:a:1|b:2")).toBe("dupPerson:a:1+b:2");
    expect(healthDocId("phone:a/b:c")).toBe("phone:a_b:c");
    expect(claimKey("phone")).toBe("claim:phone");
});
