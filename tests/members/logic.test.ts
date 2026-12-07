// Unit tests for the member rules in lib/members/logic.ts. Made-up people only.

import { describe, expect, test } from "vitest";
import {
  applyFamilyEdit,
  canEditPerson,
  claimablePeople,
  cleanJoinRequest,
  cleanNewAdult,
  cleanOnboarding,
  findEmailMatches,
  findNameMatches,
  findParentHousehold,
  isAdult,
  isOwner,
  memberView,
  MemberError,
  nameSplits,
  normalizeEmail,
  normalizeName,
  ownerUid,
  type StoredHousehold,
  familyNameOf,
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

  test("a join request finds the one family with an adult who has the parent's email", () => {
    const list = [{ id: "h1", data: family() }];
    expect(findParentHousehold(list, "MARINA@example.com", ON)).toBe("h1");
    expect(findParentHousehold(list, "kyrillos@example.com", ON)).toBe("h1");
    expect(findParentHousehold(list, "abanoub@example.com", ON)).toBeNull(); // reposed
    expect(findParentHousehold(list, "nobody@example.com", ON)).toBeNull();
    expect(findParentHousehold([...list, { id: "h2", data: family() }], "marina@example.com", ON)).toBeNull();
  });
});

/** The family with Bishoy (head) as owner and Kyrillos (adult son) linked as a regular member. */
function linkedFamily(): StoredHousehold {
  const h = family();
  h.people![0].uid = "uid-bishoy";
  h.people![2].uid = "uid-kyrillos";
  h.ownerUid = "uid-bishoy";
  return h;
}

describe("suggesting a person by name", () => {
  const one = (data: StoredHousehold, id = "h1") => [{ id, data }];

  test("names compare without case, accents, extra spaces, hyphens or apostrophes", () => {
    expect(normalizeName("  Abdél-Malak  ")).toBe("abdel malak");
    expect(normalizeName("ABDEL   malak")).toBe("abdel malak");
    expect(normalizeName("O\u2019Neil")).toBe("oneil");
    expect(normalizeName(undefined)).toBe("");
    expect(nameSplits("Mary Ann Abdel")).toEqual([
      { first: "mary", last: "ann abdel" },
      { first: "mary ann", last: "abdel" },
    ]);
    expect(nameSplits("Cher")).toEqual([]);
  });

  test("a first and last name, or a full display name, finds the one unlinked adult", () => {
    expect(findNameMatches(one(family()), { first: " marina ", last: "TESTFAMILY" }, ON)).toEqual([{ hid: "h1", personId: "p2" }]);
    expect(findNameMatches(one(family()), "Marína Test-family", ON)).toEqual([]);
    const h = family();
    h.people![1].last = "Abdel-Malak";
    expect(findNameMatches(one(h), "Marina Abdel Malak", ON)).toEqual([{ hid: "h1", personId: "p2" }]);
    expect(findNameMatches(one(h), { first: "Marina", last: "abdel  malák" }, ON)).toEqual([{ hid: "h1", personId: "p2" }]);
  });

  test("a nickname or Coptic name counts as the first name, with the last name", () => {
    const h = family();
    h.people![0].nickname = "Bob";
    h.people![0].copticName = "Pishoy";
    expect(findNameMatches(one(h), "Bob Testfamily", ON)).toEqual([{ hid: "h1", personId: "p1" }]);
    expect(findNameMatches(one(h), { first: "pishoy", last: "testfamily" }, ON)).toEqual([{ hid: "h1", personId: "p1" }]);
    expect(findNameMatches(one(h), "Bob Other", ON)).toEqual([]);
  });

  test("only living adults: not children, not reposed, not moved", () => {
    expect(findNameMatches(one(family()), "Demiana Testfamily", ON)).toEqual([]); // 11 years old
    expect(findNameMatches(one(family()), "Youssef Testfamily", ON)).toEqual([]); // a son with no birth year
    expect(findNameMatches(one(family()), "Abanoub Testfamily", ON)).toEqual([]); // reposed
    const h = family();
    h.people![2].status = "moved";
    expect(findNameMatches(one(h), "Kyrillos Testfamily", ON)).toEqual([]);
    expect(findNameMatches(one(family()), "Kyrillos Testfamily", ON)).toEqual([{ hid: "h1", personId: "p3" }]);
  });

  test("only people nobody has linked, in families that aren't archived", () => {
    const h = family();
    h.people![1].uid = "someone";
    expect(findNameMatches(one(h), "Marina Testfamily", ON)).toEqual([]);
    expect(findNameMatches(one({ ...family(), archived: true }), "Marina Testfamily", ON)).toEqual([]);
  });

  test("several candidates come back as several, so no request is made", () => {
    const matches = findNameMatches([...one(family()), ...one(family(), "h2")], "Marina Testfamily", ON);
    expect(matches).toHaveLength(2);
    expect(findNameMatches(one(family()), { first: "", last: "Testfamily" }, ON)).toEqual([]);
    expect(findNameMatches(one(family()), "", ON)).toEqual([]);
  });
});

describe("family name", () => {
  test("is the head's last name, else the first current member's", () => {
    expect(familyNameOf([{ id: "a", first: "K", last: "Kid", relation: "son" }, { id: "b", first: "H", last: "Head", relation: "head" }])).toBe("Head");
    expect(familyNameOf([{ id: "a", last: "Gone", relation: "head", status: "moved" }, { id: "b", last: "Here", relation: "son" }])).toBe("Here");
    expect(familyNameOf([{ id: "a", last: "Only", relation: "head", status: "reposed" }])).toBe("Only");
    expect(familyNameOf([])).toBe("Family");
  });
});

describe("owners", () => {
  test("the owner is the linked, living account in ownerUid", () => {
    const h = linkedFamily();
    expect(isOwner(h, "uid-bishoy")).toBe(true);
    expect(isOwner(h, "uid-kyrillos")).toBe(false);
    expect(ownerUid({ ...h, ownerUid: "uid-gone" })).toBeNull();
    expect(ownerUid({ ...h, archived: true })).toBeNull();
  });

  test("the owner edits themselves and unlinked people; members edit only themselves", () => {
    const h = linkedFamily();
    const [bishoy, marina, kyrillos, demiana] = h.people!;
    expect(canEditPerson(h, "uid-bishoy", bishoy)).toBe(true);
    expect(canEditPerson(h, "uid-bishoy", marina)).toBe(true); // hasn't signed in
    expect(canEditPerson(h, "uid-bishoy", demiana)).toBe(true); // a child
    expect(canEditPerson(h, "uid-bishoy", kyrillos)).toBe(false); // linked: his own
    expect(canEditPerson(h, "uid-kyrillos", kyrillos)).toBe(true);
    expect(canEditPerson(h, "uid-kyrillos", demiana)).toBe(false);
    expect(canEditPerson(h, "uid-kyrillos", bishoy)).toBe(false);
  });
});

describe("what a member sees", () => {
  test("only allowlisted fields, no pastoral or account data", () => {
    const view = memberView(linkedFamily(), "uid-bishoy", ON);
    expect(view.isOwner).toBe(true);
    expect(Object.keys(view).sort()).toEqual(["city", "isOwner", "people", "state", "street", "zip"]);
    for (const p of view.people) {
      expect(Object.keys(p).sort()).toEqual(
        ["adult", "copticName", "dob", "editable", "email", "first", "id", "interests", "last", "linked", "me",
          "nickname", "occupation", "owner", "phone", "relation"].sort(),
      );
    }
    const json = JSON.stringify(view);
    for (const secret of ["uid-kyrillos", "uid-bishoy", "Deacon", "statusHistory", "SMC", "\"lat\"", "\"unlisted\"", "ownerUid"]) {
      expect(json).not.toContain(secret);
    }
    expect(view.people.map((p) => p.id)).not.toContain("p5"); // reposed
    expect(view.people.find((p) => p.id === "p1")).toMatchObject({ me: true, owner: true, editable: true, occupation: "Engineer" });
    expect(view.people.find((p) => p.id === "p3")).toMatchObject({ linked: true, me: false, owner: false, editable: false });
    // bmonth is 0-based: 4 is May.
    expect(view.people.find((p) => p.id === "p6")?.dob).toBe("--05-02");
  });

  test("a linked son sees his family, may edit only himself, and isn't the owner", () => {
    const view = memberView(linkedFamily(), "uid-kyrillos", ON);
    expect(view.isOwner).toBe(false);
    expect(view.people.filter((p) => p.editable).map((p) => p.id)).toEqual(["p3"]);
  });

  test("claimable people are living, unlinked adults; heads and spouses need approval", () => {
    const h = family();
    h.people![0].uid = "uid-bishoy";
    expect(claimablePeople(h, ON)).toEqual([
      { id: "p2", first: "Marina", last: "Testfamily", needsApproval: true },
      { id: "p3", first: "Kyrillos", last: "Testfamily", needsApproval: false },
    ]);
  });
});

describe("family edits", () => {
  test("the owner changes the address, themselves, unlinked people and children; everything else is kept", () => {
    const { address, people, changes } = applyFamilyEdit(
      linkedFamily(),
      "uid-bishoy",
      {
        address: { street: "99 New Road", city: "Testville", state: "IL", zip: "60001" },
        people: [
          { id: "p1", phone: "555-0199", email: "NEW@example.com", occupation: "Teacher", relation: "spouse", status: "moved" },
          { id: "p2", phone: "555-0222" },
          { id: "p4", first: "Demi", dob: "2015-09-10" },
        ],
        addChildren: [{ first: "Mariam", last: "Testfamily", relation: "daughter", dob: "2024-01-01" }],
        lat: 0,
      },
      ON,
    );
    expect(address).toEqual({ street: "99 New Road", city: "Testville", state: "IL", zip: "60001" });
    const p1 = people.find((p) => p.id === "p1")!;
    expect(p1).toMatchObject({ phone: "555-0199", email: "new@example.com", occupation: "Teacher", relation: "head", status: "active", rank: "Deacon" });
    expect(p1.statusHistory).toEqual([{ status: "active", date: "2020-01-01" }]);
    expect(people.find((p) => p.id === "p2")?.phone).toBe("555-0222");
    expect(people.find((p) => p.id === "p4")).toMatchObject({ first: "Demi", dob: "2015-09-10" });
    const added = people.at(-1)!;
    expect(added).toMatchObject({ first: "Mariam", relation: "daughter", dob: "2024-01-01", status: "active" });
    expect(added.id).toMatch(/^w[0-9a-f]{15}$/);
    expect(changes.map((c) => c.field)).toEqual(["street", "zip", "phone", "email", "occupation", "phone", "first", "dob", "added"]);
  });

  test("a linked member edits every editable part of their own record", () => {
    const { people } = applyFamilyEdit(
      linkedFamily(),
      "uid-kyrillos",
      { people: [{ id: "p3", first: "Kero", nickname: "K", dob: "2004-06-02", occupation: "Student", interests: "Choir", phone: "555-0333" }] },
      ON,
    );
    expect(people.find((p) => p.id === "p3")).toMatchObject({
      first: "Kero", nickname: "K", dob: "2004-06-02", occupation: "Student", interests: "Choir", phone: "555-0333", uid: "uid-kyrillos",
    });
  });

  test("nobody edits another linked member, not even the owner", () => {
    expect(() => applyFamilyEdit(linkedFamily(), "uid-bishoy", { people: [{ id: "p3", phone: "1" }] }, ON)).toThrow(/only change your own/);
    expect(() => applyFamilyEdit(linkedFamily(), "uid-kyrillos", { people: [{ id: "p1", email: "x@example.com" }] }, ON)).toThrow(/only change your own/);
  });

  test("a member who isn't the owner can't change the address, unlinked people or children", () => {
    const h = linkedFamily();
    expect(() => applyFamilyEdit(h, "uid-kyrillos", { address: { street: "Elsewhere" } }, ON)).toThrow(/account holder/);
    expect(() => applyFamilyEdit(h, "uid-kyrillos", { people: [{ id: "p4", first: "Other" }] }, ON)).toThrow(/account holder/);
    expect(() => applyFamilyEdit(h, "uid-kyrillos", { people: [{ id: "p2", phone: "1" }] }, ON)).toThrow(/account holder/);
    expect(() =>
      applyFamilyEdit(h, "uid-kyrillos", { addChildren: [{ first: "A", last: "B", relation: "son", dob: "2020-01-01" }] }, ON),
    ).toThrow(/account holder/);
    try {
      applyFamilyEdit(h, "uid-kyrillos", { address: { street: "Elsewhere" } }, ON);
    } catch (e) {
      expect((e as MemberError).status).toBe(403);
    }
  });

  test("sending back unchanged values is fine for anyone", () => {
    const h = linkedFamily();
    const { changes } = applyFamilyEdit(
      h,
      "uid-kyrillos",
      { address: { street: "12 Example Lane", city: "Testville", state: "IL", zip: "60000" }, people: [{ id: "p1", phone: "555-0100" }, { id: "p6", dob: "--05-02" }] },
      ON,
    );
    expect(changes).toEqual([]);
  });

  test("a member can't make themselves a child", () => {
    expect(() => applyFamilyEdit(linkedFamily(), "uid-kyrillos", { people: [{ id: "p3", dob: "2015-01-01" }] }, ON)).toThrow(/adults/);
  });

  test("adults can't be added as children, and bad values are refused", () => {
    const h = linkedFamily();
    expect(() => applyFamilyEdit(h, "uid-bishoy", { addChildren: [{ first: "A", last: "B", relation: "son", dob: "2000-01-01" }] }, ON)).toThrow(MemberError);
    expect(() => applyFamilyEdit(h, "uid-bishoy", { addChildren: [{ first: "A", last: "B", relation: "spouse", dob: "2020-01-01" }] }, ON)).toThrow(MemberError);
    expect(() => applyFamilyEdit(h, "uid-bishoy", { people: [{ id: "p1", email: "not an email" }] }, ON)).toThrow(MemberError);
    expect(() => applyFamilyEdit(h, "uid-bishoy", { people: [{ id: "p4", dob: "2030-01-01" }] }, ON)).toThrow(MemberError);
    expect(() => applyFamilyEdit(h, "uid-bishoy", { people: [{ id: "p1", first: "" }] }, ON)).toThrow(MemberError);
    expect(() => applyFamilyEdit(h, "uid-bishoy", { address: { street: "x".repeat(301) } }, ON)).toThrow(MemberError);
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

  test("joining as a new person: an adult, never head or spouse, with the signed-in email", () => {
    const p = cleanNewAdult({ first: "Mark", last: "Testfamily", relation: "son", dob: "2000-01-01", email: "x@example.com" }, "mark@example.com", ON);
    expect(p).toMatchObject({ relation: "son", email: "mark@example.com", status: "active" });
    expect(() => cleanNewAdult({ first: "M", last: "T", relation: "head", dob: "2000-01-01" }, "m@example.com", ON)).toThrow(MemberError);
    expect(() => cleanNewAdult({ first: "M", last: "T", relation: "spouse", dob: "2000-01-01" }, "m@example.com", ON)).toThrow(MemberError);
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
