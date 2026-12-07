// Unit tests for the member rules in lib/members/logic.ts. Made-up people only.

import { describe, expect, test } from "vitest";
import {
  applyFamilyEdit,
  claimablePeople,
  cleanJoinRequest,
  cleanNewAdult,
  cleanOnboarding,
  findEmailMatches,
  findParentHousehold,
  isAdult,
  memberView,
  MemberError,
  normalizeEmail,
  type StoredHousehold,
} from "@/lib/members/logic";
import { afterSignIn, safeNext } from "@/lib/members/paths";

const ON = "2026-12-06";

function family(): StoredHousehold {
  return {
    street: "12 Example Lane",
    city: "Testville",
    state: "IL",
    zip: "60000",
    lat: 42.1,
    unlisted: false,
    people: [
      {
        id: "p1", first: "Bishoy", last: "Testfamily", relation: "head", dob: "1975-03-10",
        email: "Bishoy.Test@Example.com", phone: "555-0100", status: "active", rank: "Deacon",
        statusHistory: [{ status: "active", date: "2020-01-01" }], parish: "SMC", occupation: "Engineer",
      },
      { id: "p2", first: "Marina", last: "Testfamily", relation: "spouse", email: "marina@example.com", status: "active" },
      { id: "p3", first: "Kyrillos", last: "Testfamily", relation: "son", dob: "2004-06-01", email: "kyrillos@example.com" },
      { id: "p4", first: "Demiana", last: "Testfamily", relation: "daughter", dob: "2015-09-09" },
      { id: "p5", first: "Abanoub", last: "Testfamily", relation: "father", status: "reposed", email: "abanoub@example.com" },
      { id: "p6", first: "Youssef", last: "Testfamily", relation: "son", bmonth: 4, bday: 2 },
    ],
  };
}

describe("emails and adults", () => {
  test("emails compare trimmed and lowercased", () => {
    expect(normalizeEmail("  Bishoy.Test@Example.COM ")).toBe("bishoy.test@example.com");
    expect(normalizeEmail(undefined)).toBe("");
  });

  test("adults: 18 by birth date, or a parent relation when there's no birth date", () => {
    expect(isAdult({ dob: "2008-12-06" }, ON)).toBe(true);
    expect(isAdult({ dob: "2008-12-07" }, ON)).toBe(false);
    expect(isAdult({ relation: "spouse" }, ON)).toBe(true);
    expect(isAdult({ relation: "son" }, ON)).toBe(false);
    expect(isAdult({ relation: "son", dob: "1990-01-01" }, ON)).toBe(true);
  });
});

describe("matching a sign-in", () => {
  test("one living adult with that email matches", () => {
    const matches = findEmailMatches([{ id: "h1", data: family() }], "bishoy.test@example.com", ON);
    expect(matches).toEqual([{ hid: "h1", personId: "p1" }]);
  });

  test("an adult son listed with his own email matches", () => {
    expect(findEmailMatches([{ id: "h1", data: family() }], "kyrillos@example.com", ON)).toEqual([
      { hid: "h1", personId: "p3" },
    ]);
  });

  test("reposed people, linked people and archived families never match", () => {
    const h = family();
    h.people![1].uid = "someone";
    expect(findEmailMatches([{ id: "h1", data: h }], "abanoub@example.com", ON)).toEqual([]);
    expect(findEmailMatches([{ id: "h1", data: h }], "marina@example.com", ON)).toEqual([]);
    expect(findEmailMatches([{ id: "h1", data: { ...family(), archived: true } }], "marina@example.com", ON)).toEqual([]);
  });

  test("children never match", () => {
    const h = family();
    h.people![3].email = "demiana@example.com";
    expect(findEmailMatches([{ id: "h1", data: h }], "demiana@example.com", ON)).toEqual([]);
  });

  test("the same email in two families gives two matches (so onboarding, not a guess)", () => {
    const matches = findEmailMatches(
      [{ id: "h1", data: family() }, { id: "h2", data: family() }],
      "marina@example.com",
      ON,
    );
    expect(matches).toHaveLength(2);
  });

  test("a parent's email finds the family only through the head or spouse", () => {
    const list = [{ id: "h1", data: family() }];
    expect(findParentHousehold(list, "MARINA@example.com")).toBe("h1");
    expect(findParentHousehold(list, "kyrillos@example.com")).toBeNull();
    expect(findParentHousehold(list, "nobody@example.com")).toBeNull();
  });
});

describe("what a member sees", () => {
  test("only allowlisted fields, no pastoral or account data", () => {
    const h = family();
    h.people![0].uid = "uid-bishoy";
    h.people![2].uid = "uid-kyrillos";
    const view = memberView(h, "uid-bishoy", ON);
    expect(view.canManage).toBe(true);
    expect(Object.keys(view).sort()).toEqual(["canManage", "city", "people", "state", "street", "zip"]);
    for (const p of view.people) {
      expect(Object.keys(p).sort()).toEqual(
        ["adult", "dob", "email", "first", "id", "last", "linked", "me", "phone", "relation"].sort(),
      );
    }
    const json = JSON.stringify(view);
    for (const secret of ["uid-kyrillos", "uid-bishoy", "Deacon", "statusHistory", "SMC", "Engineer", "\"lat\"", "\"unlisted\""]) {
      expect(json).not.toContain(secret);
    }
    expect(view.people.map((p) => p.id)).not.toContain("p5"); // reposed
    expect(view.people.find((p) => p.id === "p3")).toMatchObject({ linked: true, me: false, adult: true });
    expect(view.people.find((p) => p.id === "p6")?.dob).toBe("--04-02");
  });

  test("a son can see his family but not manage it", () => {
    const h = family();
    h.people![2].uid = "uid-kyrillos";
    expect(memberView(h, "uid-kyrillos", ON).canManage).toBe(false);
  });

  test("claimable people are living, unlinked adults", () => {
    const h = family();
    h.people![1].uid = "uid-marina";
    expect(claimablePeople(h, ON).map((p) => p.id)).toEqual(["p1", "p3"]);
  });
});

describe("family edits", () => {
  test("address, phones, emails and children change; everything else is kept", () => {
    const { address, people, changes } = applyFamilyEdit(
      family(),
      {
        address: { street: "99 New Road", city: "Testville", state: "IL", zip: "60001" },
        people: [
          { id: "p1", phone: "555-0199", email: "NEW@example.com", first: "Hacked", relation: "spouse", status: "moved" },
          { id: "p4", first: "Demi", dob: "2015-09-10" },
        ],
        addChildren: [{ first: "Mariam", last: "Testfamily", relation: "daughter", dob: "2024-01-01" }],
        lat: 0,
      },
      ON,
    );
    expect(address).toEqual({ street: "99 New Road", city: "Testville", state: "IL", zip: "60001" });
    const p1 = people.find((p) => p.id === "p1")!;
    expect(p1).toMatchObject({ phone: "555-0199", email: "new@example.com", first: "Bishoy", relation: "head", status: "active", rank: "Deacon" });
    expect(p1.statusHistory).toEqual([{ status: "active", date: "2020-01-01" }]);
    expect(people.find((p) => p.id === "p4")).toMatchObject({ first: "Demi", dob: "2015-09-10" });
    const added = people.at(-1)!;
    expect(added).toMatchObject({ first: "Mariam", relation: "daughter", dob: "2024-01-01", status: "active" });
    expect(added.id).toMatch(/^w[0-9a-f]{15}$/);
    expect(changes.map((c) => c.field)).toEqual(["street", "zip", "phone", "email", "first", "dob", "added"]);
  });

  test("adults' names and birthdays can't be changed here", () => {
    const { people, changes } = applyFamilyEdit(family(), { people: [{ id: "p3", first: "Other", dob: "2010-01-01" }] }, ON);
    expect(people.find((p) => p.id === "p3")).toMatchObject({ first: "Kyrillos", dob: "2004-06-01" });
    expect(changes).toEqual([]);
  });

  test("a birthday without a year, sent back unchanged, stays", () => {
    const { changes } = applyFamilyEdit(family(), { people: [{ id: "p6", dob: "--04-02" }] }, ON);
    expect(changes).toEqual([]);
  });

  test("adults can't be added as children, and bad values are refused", () => {
    expect(() => applyFamilyEdit(family(), { addChildren: [{ first: "A", last: "B", relation: "son", dob: "2000-01-01" }] }, ON)).toThrow(MemberError);
    expect(() => applyFamilyEdit(family(), { addChildren: [{ first: "A", last: "B", relation: "spouse", dob: "2020-01-01" }] }, ON)).toThrow(MemberError);
    expect(() => applyFamilyEdit(family(), { people: [{ id: "p1", email: "not an email" }] }, ON)).toThrow(MemberError);
    expect(() => applyFamilyEdit(family(), { people: [{ id: "p4", dob: "2030-01-01" }] }, ON)).toThrow(MemberError);
    expect(() => applyFamilyEdit(family(), { address: { street: "x".repeat(301) } }, ON)).toThrow(MemberError);
  });
});

describe("onboarding, joining and requests", () => {
  test("onboarding uses the signed-in email for the first person", () => {
    const { household, people } = cleanOnboarding(
      {
        address: { street: "1 Sample St", city: "Testville", state: "IL", zip: "60000" },
        people: [
          { first: "Fady", last: "Newfamily", relation: "head", dob: "1990-02-02", email: "spoof@example.com" },
          { first: "Sara", last: "Newfamily", relation: "daughter", dob: "2020-05-05", tier: "Steady" },
        ],
      },
      "Fady@Example.com",
      ON,
    );
    expect(household.city).toBe("Testville");
    expect(people[0].email).toBe("fady@example.com");
    expect(people[1]).not.toHaveProperty("tier");
    expect(people[1]).not.toHaveProperty("email");
  });

  test("onboarding needs an adult first person and a known relation", () => {
    expect(() => cleanOnboarding({ people: [{ first: "A", last: "B", relation: "son", dob: "2015-01-01" }] }, "a@example.com", ON)).toThrow(/adults/);
    expect(() => cleanOnboarding({ people: [{ first: "A", last: "B", relation: "boss" }] }, "a@example.com", ON)).toThrow(MemberError);
    expect(() => cleanOnboarding({ people: [] }, "a@example.com", ON)).toThrow(MemberError);
  });

  test("joining as a new person: an adult, never the head, with the signed-in email", () => {
    const p = cleanNewAdult({ first: "Mark", last: "Testfamily", relation: "son", dob: "2000-01-01", email: "x@example.com" }, "mark@example.com", ON);
    expect(p).toMatchObject({ relation: "son", email: "mark@example.com", status: "active" });
    expect(() => cleanNewAdult({ first: "M", last: "T", relation: "head", dob: "2000-01-01" }, "m@example.com", ON)).toThrow(MemberError);
    expect(() => cleanNewAdult({ first: "M", last: "T", relation: "son", dob: "2012-01-01" }, "m@example.com", ON)).toThrow(/adults/);
  });

  test("join requests need a parent's email and an adult requester", () => {
    expect(cleanJoinRequest({ parentEmail: " Dad@Example.com", first: "Mark", last: "T", dob: "2000-01-01" }, ON).parentEmail).toBe("dad@example.com");
    expect(() => cleanJoinRequest({ first: "Mark", last: "T", dob: "2000-01-01" }, ON)).toThrow(MemberError);
    expect(() => cleanJoinRequest({ parentEmail: "d@example.com", first: "M", last: "T", dob: "2012-01-01" }, ON)).toThrow(MemberError);
  });
});

describe("where sign-in goes next", () => {
  test("only same-site paths are followed", () => {
    expect(safeNext("/family")).toBe("/family");
    expect(safeNext("//evil.example")).toBe("/family");
    expect(safeNext("https://evil.example")).toBe("/family");
    expect(safeNext("/\\evil.example")).toBe("/family");
  });

  test("invites keep their link; unmatched sign-ins go to onboarding", () => {
    expect(afterSignIn("onboarding", "/join/abc")).toBe("/join/abc");
    expect(afterSignIn("onboarding", "/family")).toBe("/onboarding");
    expect(afterSignIn("linked", null)).toBe("/family");
  });
});
