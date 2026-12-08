// Integration tests for lib/members/store.ts against the Firestore and Auth
// emulators. Made-up people only. Run with: npm run test:members
// (skipped when the emulators aren't running).

import { beforeAll, beforeEach, describe, expect, test } from "vitest";
import { deleteApp, getApps, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore, Timestamp, type Firestore } from "firebase-admin/firestore";
import {
  acceptInvite,
  C,
  createInvite,
  decideJoinRequest,
  decideJoinRequestByClergy,
  decideNameMatch,
  decideNameMatchByClergy,
  decideTransfer,
  decideTransferByClergy,
  findLink,
  getFamily,
  hashToken,
  joinRequestsForClergy,
  linkOnSignIn,
  listRequests,
  nameMatchesForClergy,
  onboardingState,
  previewInvite,
  recentEvents,
  requestJoin,
  submitOnboarding,
  transferOwnershipByClergy,
  transferRequestsForClergy,
  undoLink,
  updateFamily,
  type Actor,
} from "@/lib/members/store";
import { endSession, verifySession } from "@/lib/members/sessionCore";

// The emulators' project, so emulator ID tokens verify.
const PROJECT = process.env.GCLOUD_PROJECT ?? "demo-stmary-rules";
const running = !!process.env.FIRESTORE_EMULATOR_HOST && !!process.env.FIREBASE_AUTH_EMULATOR_HOST;

let db: Firestore;

const father: Actor = { uid: "uid-father", email: "george.sample@example.com" };
const mother: Actor = { uid: "uid-mother", email: "nadia.sample@example.com" };
const son: Actor = { uid: "uid-son", email: "peter.sample@example.com" };
const stranger: Actor = { uid: "uid-stranger", email: "someone.else@example.com" };

function sampleHousehold() {
  return {
    street: "7 Fictional Ave",
    city: "Testville",
    state: "IL",
    zip: "60000",
    lat: 42.0,
    lng: -88.0,
    createdAt: Timestamp.fromDate(new Date("2020-01-01")),
    people: [
      { id: "f1", first: "George", last: "Sample", relation: "head", dob: "1970-01-01", email: "George.Sample@example.com", status: "active", rank: "Deacon" },
      { id: "f2", first: "Nadia", last: "Sample", relation: "spouse", dob: "1972-02-02", email: "nadia.sample@example.com", status: "active" },
      { id: "f3", first: "Peter", last: "Sample", relation: "son", dob: "2003-03-03", status: "active" },
      { id: "f4", first: "Mary", last: "Sample", relation: "daughter", dob: "2016-04-04", status: "active" },
    ],
  };
}

async function clear() {
  await fetch(`http://${process.env.FIRESTORE_EMULATOR_HOST}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, {
    method: "DELETE",
  });
}

async function household(id = "hs1") {
  return (await db.collection(C.households).doc(id).get()).data()!;
}

async function count(collection: string) {
  return (await db.collection(collection).get()).size;
}

describe.skipIf(!running)("member store on the emulators", () => {
  beforeAll(async () => {
    for (const app of getApps()) await deleteApp(app);
    const app = initializeApp({ projectId: PROJECT });
    db = getFirestore(app);
  });

  beforeEach(async () => {
    await clear();
    await db.collection(C.households).doc("hs1").set(sampleHousehold());
    await db.collection(C.households).doc("hs2").set({
      street: "9 Other St",
      people: [{ id: "o1", first: "Samuel", last: "Other", relation: "head", email: "samuel.other@example.com", status: "active" }],
    });
  });

  // Father signs in first, so he owns the family.
  async function fatherOwns() {
    expect(await linkOnSignIn(db, father)).toEqual({ status: "linked" });
  }

  // Father owns the family; Peter (son) joins through an invite as a regular member.
  async function sonJoins() {
    await fatherOwns();
    const { token } = await createInvite(db, father);
    expect(await acceptInvite(db, son, token, { personId: "f3" })).toBe("joined");
  }

  describe("linking on sign-in", () => {
    test("one match links the person, makes the first member the owner, and leaves an undoable notice", async () => {
      await fatherOwns();
      const h = await household();
      expect(h.people[0]).toMatchObject({ uid: father.uid, rank: "Deacon", email: "George.Sample@example.com" });
      expect(h.ownerUid).toBe(father.uid);
      expect(h.updatedBy).toBe(father.email);
      expect(h.updatedAt).toBeInstanceOf(Timestamp);
      expect(h.createdAt).toBeInstanceOf(Timestamp);
      expect((await db.collection(C.links).doc(father.uid).get()).data()).toMatchObject({ hid: "hs1", personId: "f1" });
      const [event] = await recentEvents(db);
      expect(event).toMatchObject({ type: "linked", email: father.email, hid: "hs1", personId: "f1", name: "George Sample", undone: false });
      expect(await count(C.changes)).toBe(1);

      // Signing in again changes nothing.
      expect(await linkOnSignIn(db, father)).toEqual({ status: "member" });
      expect(await count(C.events)).toBe(1);

      // The next member to link is a regular member.
      expect(await linkOnSignIn(db, mother)).toEqual({ status: "linked" });
      expect((await household()).ownerUid).toBe(father.uid);

      // Clergy undo the father's link: the person stays, the account and ownership come off.
      await undoLink(db, event.id, "clergy@example.com");
      const after = await household();
      expect(after.people[0].uid).toBeUndefined();
      expect(after.people[0].rank).toBe("Deacon");
      expect(after.ownerUid).toBeUndefined();
      expect(after.updatedBy).toBe("clergy@example.com");
      expect(await findLink(db, father.uid)).toBeNull();
      await expect(undoLink(db, event.id, "clergy@example.com")).rejects.toThrow(/already undone/);
    });

    test("a link clergy made in the CMS is noted once, as an undoable notice", async () => {
      // Approving a website sign-up in the intake queue puts the uid on the person
      // directly, with no member link record yet.
      const h = sampleHousehold();
      const people = h.people.map((p, i) => (i === 0 ? { ...p, uid: father.uid } : p));
      await db.collection(C.households).doc("hs1").set({ ...h, people, updatedBy: "clergy@example.com" });

      expect(await linkOnSignIn(db, father)).toEqual({ status: "member" });
      expect((await household()).ownerUid).toBe(father.uid); // first to link owns it
      const [event] = await recentEvents(db);
      expect(event).toMatchObject({ type: "linked-intake", hid: "hs1", personId: "f1", by: "clergy@example.com", undone: false });

      // Later sign-ins add nothing.
      await linkOnSignIn(db, father);
      expect(await count(C.events)).toBe(1);

      await undoLink(db, event.id, "clergy@example.com");
      expect((await household()).people[0].uid).toBeUndefined();
    });

    test("two requests noticing a CMS-made link at once leave one notice", async () => {
      const h = sampleHousehold();
      const people = h.people.map((p, i) => (i === 0 ? { ...p, uid: father.uid } : p));
      await db.collection(C.households).doc("hs1").set({ ...h, people });
      const [a, b] = await Promise.all([findLink(db, father.uid), findLink(db, father.uid)]);
      expect(a?.personId).toBe("f1");
      expect(b?.personId).toBe("f1");
      expect(await count(C.events)).toBe(1);
    });

    test("a CMS-made link leaves an existing owner alone", async () => {
      const h = sampleHousehold();
      const people = h.people.map((p, i) => (i === 0 ? { ...p, uid: "uid-owner" } : i === 1 ? { ...p, uid: mother.uid } : p));
      await db.collection(C.households).doc("hs1").set({ ...h, people, ownerUid: "uid-owner" });
      await linkOnSignIn(db, mother);
      expect((await household()).ownerUid).toBe("uid-owner");
    });

    test("no match, or two matches, goes to onboarding without linking", async () => {
      expect(await linkOnSignIn(db, stranger)).toEqual({ status: "onboarding" });
      await db.collection(C.households).doc("hs3").set({
        people: [{ id: "d1", first: "Nadia", last: "Twin", relation: "head", email: mother.email }],
      });
      expect(await linkOnSignIn(db, mother)).toEqual({ status: "onboarding" });
      expect(await count(C.links)).toBe(0);
      expect(await count(C.events)).toBe(0);
    });

    test("a link set by clergy in the CMS is found, and one they remove is dropped", async () => {
      const h = sampleHousehold();
      const people: Record<string, unknown>[] = [...h.people];
      people[1] = { ...people[1], uid: mother.uid };
      await db.collection(C.households).doc("hs1").set({ ...h, people });
      expect((await findLink(db, mother.uid))?.personId).toBe("f2");
      await db.collection(C.households).doc("hs1").set(sampleHousehold());
      expect(await findLink(db, mother.uid)).toBeNull();
      expect((await db.collection(C.links).doc(mother.uid).get()).exists).toBe(false);
    });
  });

  describe("the family page", () => {
    test("returns only member-safe fields", async () => {
      await fatherOwns();
      const family = await getFamily(db, father.uid);
      const json = JSON.stringify(family);
      expect(json).not.toContain("Deacon");
      expect(json).not.toContain(father.uid);
      expect(json).not.toContain("ownerUid");
      expect(json).not.toContain("\"lat\"");
      expect(family?.isOwner).toBe(true);
      expect(await getFamily(db, stranger.uid)).toBeNull();
    });

    test("the owner edits the address, themselves, unlinked people and children; every change is logged", async () => {
      await fatherOwns();
      const family = await updateFamily(db, father, {
        address: { street: "8 Fictional Ave", city: "Testville", state: "IL", zip: "60000" },
        people: [{ id: "f4", first: "Maryam" }, { id: "f2", phone: "555-0123" }, { id: "f1", occupation: "Teacher" }],
        addChildren: [{ first: "Paul", last: "Sample", relation: "son", dob: "2023-05-05" }],
        archived: true,
        ownerUid: "someone-else",
      });
      expect(family.street).toBe("8 Fictional Ave");
      const h = await household();
      expect(h.archived).toBeUndefined();
      expect(h.ownerUid).toBe(father.uid);
      expect(h.lat).toBe(42.0);
      expect(h.people.find((p: { id: string }) => p.id === "f4").first).toBe("Maryam");
      expect(h.people.find((p: { id: string }) => p.id === "f1").occupation).toBe("Teacher");
      expect(h.people).toHaveLength(5);
      expect(h.updatedBy).toBe(father.email);
      const log = (await db.collection(C.changes).where("action", "==", "edit").get()).docs[0].data();
      expect(log).toMatchObject({ hid: "hs1", uid: father.uid, by: father.email });
      expect(log.changes.map((c: { field: string }) => c.field)).toEqual(["street", "occupation", "phone", "first", "added"]);
    });

    test("a linked member edits only themselves; nobody edits another linked member", async () => {
      await sonJoins();
      await updateFamily(db, son, { people: [{ id: "f3", phone: "555-0303", interests: "Choir" }] });
      expect((await household()).people[2]).toMatchObject({ phone: "555-0303", interests: "Choir", uid: son.uid });

      await expect(updateFamily(db, son, { people: [{ id: "f1", phone: "1" }] })).rejects.toThrow(/only change your own/);
      await expect(updateFamily(db, father, { people: [{ id: "f3", phone: "1" }] })).rejects.toThrow(/only change your own/);
      expect((await household()).people[2].phone).toBe("555-0303");
    });

    test("a member who isn't the owner can't change the address, children or unlinked people, or invite", async () => {
      await sonJoins();
      await expect(updateFamily(db, son, { address: { street: "Elsewhere" } })).rejects.toThrow(/account holder/);
      await expect(updateFamily(db, son, { people: [{ id: "f4", first: "Other" }] })).rejects.toThrow(/account holder/);
      await expect(updateFamily(db, son, { people: [{ id: "f2", phone: "1" }] })).rejects.toThrow(/account holder/);
      await expect(
        updateFamily(db, son, { addChildren: [{ first: "Paul", last: "Sample", relation: "son", dob: "2023-05-05" }] }),
      ).rejects.toThrow(/account holder/);
      await expect(createInvite(db, son)).rejects.toThrow(/account holder/);
      const h = await household();
      expect(h.street).toBe("7 Fictional Ave");
      expect(h.people).toHaveLength(4);
      expect(await count(C.changes)).toBe(2); // the link and the join, no edits
    });
  });

  describe("onboarding", () => {
    test("creates one pending Website intake for clergy, updated if sent again", async () => {
      const form = {
        address: { street: "3 Newcomer Rd", city: "Testville", state: "IL", zip: "60000" },
        people: [
          { first: "Fady", last: "Newcomer", relation: "head", dob: "1988-08-08" },
          { first: "Sara", last: "Newcomer", relation: "daughter", dob: "2019-09-09" },
        ],
      };
      await submitOnboarding(db, stranger, form);
      await submitOnboarding(db, stranger, { ...form, people: [form.people[0]] });
      const docs = (await db.collection(C.intake).get()).docs;
      expect(docs).toHaveLength(1);
      const intake = docs[0].data();
      expect(intake).toMatchObject({ status: "pending", source: "Website", uid: stranger.uid });
      expect(typeof intake.receivedAt).toBe("string");
      expect(intake.people).toHaveLength(1);
      expect(intake.people[0]).toMatchObject({ first: "Fady", email: stranger.email });
      expect(await onboardingState(db, stranger.uid)).toEqual({
        pendingIntake: true,
        pendingRequest: false,
        pendingTransfer: false,
        pendingNameMatch: true, // the name was checked; nobody matched, which the member never learns
      });
    });

    test("a linked member can't onboard again", async () => {
      await fatherOwns();
      await expect(
        submitOnboarding(db, father, { people: [{ first: "G", last: "S", relation: "head", dob: "1970-01-01" }] }),
      ).rejects.toThrow(/already linked/);
    });
  });

  describe("invites", () => {
    test("an invite link works for 24 hours", async () => {
      await fatherOwns();
      const before = Date.now();
      const { expiresAt } = await createInvite(db, father);
      const hours = (Date.parse(expiresAt) - before) / 3600_000;
      expect(hours).toBeGreaterThan(23.9);
      expect(hours).toBeLessThanOrEqual(24.01);
    });

    test("an invitee claims a listed adult as a regular member, once; the token is stored only as a hash", async () => {
      await fatherOwns();
      const { token } = await createInvite(db, father);
      expect((await db.collection(C.invites).doc(token).get()).exists).toBe(false);
      expect((await db.collection(C.invites).doc(hashToken(token)).get()).exists).toBe(true);

      const preview = await previewInvite(db, token);
      expect(preview).toEqual({
        familyName: "Sample",
        people: [
          { id: "f2", first: "Nadia", last: "Sample", needsApproval: true },
          { id: "f3", first: "Peter", last: "Sample", needsApproval: false },
        ],
      });
      expect(JSON.stringify(preview)).not.toContain("Mary"); // children aren't offered

      expect(await acceptInvite(db, son, token, { personId: "f3" })).toBe("joined");
      const h = await household();
      expect(h.people[2]).toMatchObject({ uid: son.uid, email: son.email });
      expect(h.ownerUid).toBe(father.uid);
      const family = await getFamily(db, son.uid);
      expect(family?.isOwner).toBe(false);
      expect(family?.people.find((p) => p.me)?.id).toBe("f3");
      expect((await recentEvents(db)).map((e) => e.type)).toContain("joined-invite");

      expect(await previewInvite(db, token)).toBeNull();
      await expect(acceptInvite(db, stranger, token, { personId: "f3" })).rejects.toThrow(/expired or was already used/);
    });

    test("an invitee can add themselves, but not as head, spouse or a child", async () => {
      await fatherOwns();
      const { token } = await createInvite(db, father);
      for (const relation of ["head", "spouse"]) {
        await expect(
          acceptInvite(db, stranger, token, { add: { first: "Mina", last: "Sample", relation, dob: "1999-01-01" } }),
        ).rejects.toThrow(/relation/);
      }
      await expect(
        acceptInvite(db, stranger, token, { add: { first: "Mina", last: "Sample", relation: "son", dob: "2012-01-01" } }),
      ).rejects.toThrow(/adults/);
      await expect(acceptInvite(db, stranger, token, { personId: "f4" })).rejects.toThrow(/can't be linked/);
      await expect(acceptInvite(db, stranger, token, { personId: "f1" })).rejects.toThrow(/can't be linked/);
      await acceptInvite(db, stranger, token, { add: { first: "Mina", last: "Sample", relation: "son", dob: "1999-01-01" } });
      const h = await household();
      expect(h.people.at(-1)).toMatchObject({ first: "Mina", relation: "son", uid: stranger.uid, email: stranger.email });
    });

    test("claiming the spouse asks the owner; approving makes the claimant the owner", async () => {
      await fatherOwns();
      const { token } = await createInvite(db, father);
      expect(await acceptInvite(db, mother, token, { personId: "f2" })).toBe("requested");
      expect((await household()).people[1].uid).toBeUndefined();
      expect(await previewInvite(db, token)).toBeNull(); // the invite is used up
      expect(await onboardingState(db, mother.uid)).toEqual({ pendingIntake: false, pendingRequest: false, pendingTransfer: true, pendingNameMatch: false });

      const requests = await listRequests(db, father);
      expect(requests.transfer).toEqual([{ id: mother.uid, email: mother.email, personId: "f2", personName: "Nadia Sample" }]);
      await decideTransfer(db, father, mother.uid, true);

      const h = await household();
      expect(h.people[1].uid).toBe(mother.uid);
      expect(h.ownerUid).toBe(mother.uid);
      expect(h.people[0].uid).toBe(father.uid); // the old owner stays, as a regular member
      expect((await getFamily(db, mother.uid))?.isOwner).toBe(true);
      expect((await getFamily(db, father.uid))?.isOwner).toBe(false);
      await expect(updateFamily(db, father, { address: { street: "Elsewhere" } })).rejects.toThrow(/account holder/);
      await updateFamily(db, mother, { address: { street: "10 Fictional Ave" } });
      expect((await recentEvents(db)).map((e) => e.type)).toContain("owner-transfer");
    });

    test("a declined transfer changes nothing, and the claimant sees the same message", async () => {
      await fatherOwns();
      const { token } = await createInvite(db, father);
      await acceptInvite(db, mother, token, { personId: "f2" });
      const waiting = await onboardingState(db, mother.uid);
      await expect(decideTransfer(db, mother, mother.uid, true)).rejects.toThrow(/account/);
      await decideTransfer(db, father, mother.uid, false);
      const h = await household();
      expect(h.people[1].uid).toBeUndefined();
      expect(h.ownerUid).toBe(father.uid);
      expect(await onboardingState(db, mother.uid)).toEqual(waiting);
      expect((await listRequests(db, father)).transfer).toEqual([]);
    });

    test("expired invites don't work", async () => {
      await fatherOwns();
      const { token } = await createInvite(db, father);
      await db.collection(C.invites).doc(hashToken(token)).update({ expiresAt: Timestamp.fromMillis(Date.now() - 1000) });
      expect(await previewInvite(db, token)).toBeNull();
      await expect(acceptInvite(db, son, token, { personId: "f3" })).rejects.toThrow(/expired/);
    });
  });

  describe("join requests", () => {
    const form = { first: "Peter", last: "Sample", dob: "2003-03-03", phone: "555-0177" };

    test("the same answer either way; only that family's owner sees it", async () => {
      await requestJoin(db, son, { ...form, parentEmail: "NADIA.sample@example.com" });
      await requestJoin(db, stranger, { ...form, parentEmail: "nobody@example.com" });
      const expected = { pendingIntake: false, pendingRequest: true, pendingTransfer: false, pendingNameMatch: false };
      expect(await onboardingState(db, son.uid)).toEqual(expected);
      expect(await onboardingState(db, stranger.uid)).toEqual(expected);

      await fatherOwns();
      expect((await listRequests(db, father)).join).toEqual([{ id: son.uid, first: "Peter", last: "Sample", email: son.email }]);

      // A linked member who isn't the owner sees nothing, and neither does another family.
      await linkOnSignIn(db, mother);
      expect(await listRequests(db, mother)).toEqual({ join: [], transfer: [], nameMatch: [] });
      await linkOnSignIn(db, { uid: "uid-samuel", email: "samuel.other@example.com" });
      expect(await listRequests(db, { uid: "uid-samuel", email: "samuel.other@example.com" })).toEqual({ join: [], transfer: [], nameMatch: [] });
    });

    test("declined, waiting and unmatched requests all look the same to the requester", async () => {
      await requestJoin(db, son, { ...form, parentEmail: father.email });
      await requestJoin(db, stranger, { ...form, parentEmail: "nobody@example.com" });
      const waiting = await onboardingState(db, son.uid);
      await fatherOwns();
      await decideJoinRequest(db, father, son.uid, { approve: false });
      expect(await onboardingState(db, son.uid)).toEqual(waiting);
      expect(await onboardingState(db, stranger.uid)).toEqual(waiting);
    });

    test("approving can't link an account clergy already linked in the CMS", async () => {
      await requestJoin(db, son, { ...form, parentEmail: father.email });
      const h = sampleHousehold();
      const people: Record<string, unknown>[] = [...h.people];
      people[2] = { ...people[2], uid: son.uid };
      await db.collection(C.households).doc("hs1").set({ ...h, people });
      await fatherOwns();
      await expect(decideJoinRequest(db, father, son.uid, { approve: true, relation: "son" })).rejects.toThrow(/already joined/);
      expect((await household()).people).toHaveLength(4);
    });

    test("approving links the requester to a listed person, but never to the head or spouse", async () => {
      await requestJoin(db, son, { ...form, parentEmail: father.email });
      await fatherOwns();
      await expect(decideJoinRequest(db, father, son.uid, { approve: true, personId: "f2" })).rejects.toThrow(/can't be linked/);
      await decideJoinRequest(db, father, son.uid, { approve: true, personId: "f3" });
      expect((await household()).people[2].uid).toBe(son.uid);
      expect((await household()).ownerUid).toBe(father.uid);
      expect((await db.collection(C.joinRequests).doc(son.uid).get()).data()).toMatchObject({
        status: "approved",
        decidedBy: father.email,
      });
      const event = (await recentEvents(db)).find((e) => e.type === "joined-request");
      expect(event).toMatchObject({ email: son.email, by: father.email, personId: "f3" });
      await expect(decideJoinRequest(db, father, son.uid, { approve: true, personId: "f3" })).rejects.toThrow(/isn't waiting/);
    });

    test("approving can add the requester as a new person; declining doesn't link", async () => {
      await requestJoin(db, stranger, { first: "Mina", last: "Sample", dob: "1998-01-01", parentEmail: father.email });
      await requestJoin(db, son, { ...form, parentEmail: father.email });
      await fatherOwns();
      await expect(decideJoinRequest(db, father, stranger.uid, { approve: true, relation: "spouse" })).rejects.toThrow(/relation/);
      await decideJoinRequest(db, father, stranger.uid, { approve: true, relation: "son" });
      await decideJoinRequest(db, father, son.uid, { approve: false });
      const h = await household();
      expect(h.people.at(-1)).toMatchObject({ first: "Mina", relation: "son", uid: stranger.uid, email: stranger.email });
      expect(h.people[2].uid).toBeUndefined();
      expect((await db.collection(C.joinRequests).doc(son.uid).get()).get("status")).toBe("declined");
    });

    test("only the owner decides requests", async () => {
      await requestJoin(db, stranger, { ...form, parentEmail: father.email });
      await sonJoins();
      await expect(decideJoinRequest(db, son, stranger.uid, { approve: true, relation: "son" })).rejects.toThrow(/account holder/);
    });
  });

  describe("name matches", () => {
    // Accounts whose emails the directory doesn't have.
    const nadia: Actor = { uid: "uid-nadia-alt", email: "nadia.personal@example.com" };
    const peter: Actor = { uid: "uid-peter-alt", email: "pete.s@example.com" };

    async function nameMatch(uid: string) {
      return (await db.collection(C.nameMatches).doc(uid).get()).data();
    }

    test("one matching person asks that family; none or several ask nobody", async () => {
      await fatherOwns();
      expect(await linkOnSignIn(db, peter, "Peter Sample")).toEqual({ status: "onboarding" });
      expect(await nameMatch(peter.uid)).toMatchObject({ status: "pending", hid: "hs1", personId: "f3", source: "google" });
      expect((await listRequests(db, father)).nameMatch).toEqual([
        { id: peter.uid, name: "Peter Sample", email: peter.email, personId: "f3", personName: "Peter Sample", transfer: false },
      ]);

      // Nobody by that name, a child's name, or the owner's own (linked) name: nothing to ask.
      for (const [uid, name] of [["uid-a", "Nobody Here"], ["uid-b", "Mary Sample"], ["uid-c", "George Sample"]]) {
        await linkOnSignIn(db, { uid, email: `${uid}@example.com` }, name);
        expect(await nameMatch(uid)).toMatchObject({ status: "unmatched", hid: null, personId: null });
      }

      // Two unlinked Peter Samples: nobody is asked.
      await db.collection(C.households).doc("hs3").set({
        people: [{ id: "t1", first: "Peter", last: "Sample", relation: "head", status: "active" }],
      });
      await linkOnSignIn(db, { uid: "uid-d", email: "d@example.com" }, "Peter Sample");
      expect(await nameMatch("uid-d")).toMatchObject({ status: "unmatched", hid: null });
      expect((await listRequests(db, father)).nameMatch).toHaveLength(1);
      expect(await count(C.links)).toBe(1);
    });

    test("a member who signed in by email link is checked when they send the onboarding form", async () => {
      await fatherOwns();
      expect(await linkOnSignIn(db, peter)).toEqual({ status: "onboarding" });
      expect(await nameMatch(peter.uid)).toBeUndefined();
      await submitOnboarding(db, peter, {
        address: { street: "1 Elsewhere" },
        people: [{ first: " peter ", last: "SAMPLE", relation: "head", dob: "2003-03-03" }],
      });
      expect(await nameMatch(peter.uid)).toMatchObject({ status: "pending", personId: "f3", source: "onboarding" });

      // Approved, the family form is closed, so clergy can't link the account to a second family.
      await decideNameMatch(db, father, peter.uid, true);
      const [intake] = (await db.collection(C.intake).where("uid", "==", peter.uid).get()).docs;
      expect(intake.data()).toMatchObject({ status: "merged", hid: "hs1" });
      expect(intake.get("note")).toContain("Peter Sample");
      expect(await onboardingState(db, peter.uid)).toMatchObject({ pendingIntake: false, pendingNameMatch: false });
    });

    test("the requester's view is the same whether or not anyone matched", async () => {
      await fatherOwns();
      const matched = await linkOnSignIn(db, peter, "Peter Sample");
      const unmatched = await linkOnSignIn(db, stranger, "Someone Unknown");
      expect(matched).toEqual(unmatched);
      expect(await onboardingState(db, peter.uid)).toEqual(await onboardingState(db, stranger.uid));
      expect(await onboardingState(db, peter.uid)).toMatchObject({ pendingNameMatch: true });

      // The same through the onboarding form, for email-link sign-ins.
      const form = (first: string, last: string) => ({
        address: { street: "1 Elsewhere" },
        people: [{ first, last, relation: "head", dob: "1980-01-01" }],
      });
      const a: Actor = { uid: "uid-form-a", email: "form.a@example.com" };
      const b: Actor = { uid: "uid-form-b", email: "form.b@example.com" };
      expect(typeof (await submitOnboarding(db, a, form("Nadia", "Sample")))).toBe("string");
      expect(typeof (await submitOnboarding(db, b, form("Nobody", "Here")))).toBe("string");
      expect((await nameMatch(a.uid))?.status).toBe("pending");
      expect((await nameMatch(b.uid))?.status).toBe("unmatched");
      expect(await onboardingState(db, a.uid)).toEqual(await onboardingState(db, b.uid));

      // A declined request looks the same too.
      await decideNameMatch(db, father, peter.uid, false);
      expect(await onboardingState(db, peter.uid)).toEqual(await onboardingState(db, stranger.uid));
    });

    test("the owner approves and the account is linked, with a notice clergy can undo", async () => {
      await fatherOwns();
      await linkOnSignIn(db, peter, "Peter Sample");
      await decideNameMatch(db, father, peter.uid, true);
      const h = await household();
      expect(h.people[2]).toMatchObject({ uid: peter.uid, email: peter.email });
      expect(h.ownerUid).toBe(father.uid);
      expect((await getFamily(db, peter.uid))?.people.find((p) => p.me)?.id).toBe("f3");
      expect(await nameMatch(peter.uid)).toMatchObject({ status: "approved", decidedBy: father.email });
      expect((await listRequests(db, father)).nameMatch).toEqual([]);
      const log = (await db.collection(C.changes).where("action", "==", "approve-name-match").get()).docs[0].data();
      expect(log).toMatchObject({ hid: "hs1", uid: father.uid });

      const event = (await recentEvents(db)).find((e) => e.type === "joined-name-match")!;
      expect(event).toMatchObject({ email: peter.email, by: father.email, personId: "f3" });
      await undoLink(db, event.id, "clergy@example.com");
      expect((await household()).people[2].uid).toBeUndefined();
      expect(await findLink(db, peter.uid)).toBeNull();
      await expect(decideNameMatch(db, father, peter.uid, true)).rejects.toThrow(/isn't waiting/);
    });

    test("the owner declines and nothing changes; that person isn't suggested to them again", async () => {
      await fatherOwns();
      await linkOnSignIn(db, peter, "Peter Sample");
      const before = await household();
      await decideNameMatch(db, father, peter.uid, false);
      expect(await household()).toEqual(before);
      expect(await findLink(db, peter.uid)).toBeNull();
      expect((await listRequests(db, father)).nameMatch).toEqual([]);

      await linkOnSignIn(db, peter, "Peter Sample");
      expect(await nameMatch(peter.uid)).toMatchObject({ status: "unmatched", declined: ["hs1/f3"] });
      expect((await listRequests(db, father)).nameMatch).toEqual([]);
    });

    test("the head or spouse goes through the transfer rule: only the owner approves, and ownership moves", async () => {
      await sonJoins();
      await linkOnSignIn(db, nadia, "Nadia Sample");
      expect((await listRequests(db, father)).nameMatch).toEqual([
        expect.objectContaining({ id: nadia.uid, personId: "f2", personName: "Nadia Sample", transfer: true }),
      ]);
      await expect(decideNameMatch(db, son, nadia.uid, true)).rejects.toThrow(/account holder/);
      await expect(decideNameMatchByClergy(db, nadia.uid, true, "clergy@example.com")).rejects.toThrow(/account holder/);
      expect(await nameMatchesForClergy(db)).toEqual([]);

      await decideNameMatch(db, father, nadia.uid, true);
      const h = await household();
      expect(h.people[1].uid).toBe(nadia.uid);
      expect(h.ownerUid).toBe(nadia.uid);
      expect(h.people[0].uid).toBe(father.uid); // the old owner stays, as a regular member
      expect((await getFamily(db, nadia.uid))?.isOwner).toBe(true);
      expect((await getFamily(db, father.uid))?.isOwner).toBe(false);
      const event = (await recentEvents(db)).find((e) => e.type === "owner-transfer");
      expect(event).toMatchObject({ email: nadia.email, by: father.email, personId: "f2" });
    });

    test("with no owner, clergy decide through their endpoint's functions", async () => {
      await linkOnSignIn(db, nadia, "Nadia Sample");
      await linkOnSignIn(db, peter, "Peter Sample");
      expect((await nameMatchesForClergy(db)).map((r) => [r.id, r.hid, r.familyName, r.transfer])).toEqual([
        [nadia.uid, "hs1", "Sample", true],
        [peter.uid, "hs1", "Sample", false],
      ]);
      // Nobody in the family can decide; there's no owner to ask.
      await expect(decideNameMatch(db, stranger, nadia.uid, true)).rejects.toThrow(/isn't linked/);

      await decideNameMatchByClergy(db, peter.uid, false, "clergy@example.com");
      await decideNameMatchByClergy(db, nadia.uid, true, "clergy@example.com");
      const h = await household();
      expect(h.people[1].uid).toBe(nadia.uid);
      expect(h.people[2].uid).toBeUndefined();
      expect(h.ownerUid).toBe(nadia.uid); // the first member to link owns the family
      const event = (await recentEvents(db)).find((e) => e.type === "joined-name-match");
      expect(event).toMatchObject({ email: nadia.email, by: "clergy@example.com", personId: "f2" });
      expect(await nameMatchesForClergy(db)).toEqual([]);
    });

    test("members who aren't the owner, and strangers, can't decide", async () => {
      await sonJoins();
      await linkOnSignIn(db, { uid: "uid-x", email: "x@example.com" }, "Nadia Sample");
      await expect(decideNameMatch(db, son, "uid-x", true)).rejects.toThrow(/account holder/);
      await expect(decideNameMatch(db, stranger, "uid-x", true)).rejects.toThrow(/isn't linked/);
      await linkOnSignIn(db, { uid: "uid-samuel", email: "samuel.other@example.com" });
      await expect(decideNameMatch(db, { uid: "uid-samuel", email: "samuel.other@example.com" }, "uid-x", true)).rejects.toThrow(
        /isn't waiting/,
      );
      expect((await household()).people[1].uid).toBeUndefined();
      expect((await nameMatch("uid-x"))?.status).toBe("pending");
    });

    test("one open request per account, and one made harmless when the person links another way", async () => {
      await fatherOwns();
      await linkOnSignIn(db, peter, "Peter Sample");
      const first = await nameMatch(peter.uid);
      // Trying another name while one is open changes nothing.
      await linkOnSignIn(db, peter, "Nadia Sample");
      await submitOnboarding(db, peter, { people: [{ first: "Nadia", last: "Sample", relation: "head", dob: "1972-02-02" }] });
      expect(await nameMatch(peter.uid)).toEqual(first);
      expect((await listRequests(db, father)).nameMatch).toHaveLength(1);

      // Peter's own account links through an invite meanwhile.
      const { token } = await createInvite(db, father);
      await acceptInvite(db, son, token, { personId: "f3" });
      expect((await listRequests(db, father)).nameMatch).toEqual([]);
      await expect(decideNameMatch(db, father, peter.uid, true)).rejects.toThrow(/no longer applies/);
      expect(await nameMatch(peter.uid)).toMatchObject({ status: "stale" });
      expect((await household()).people[2].uid).toBe(son.uid);
    });
  });

  describe("clergy", () => {
    test("clergy pass ownership to another linked member", async () => {
      await sonJoins();
      await transferOwnershipByClergy(db, "hs1", "f3", "clergy@example.com");
      const h = await household();
      expect(h.ownerUid).toBe(son.uid);
      expect(h.updatedBy).toBe("clergy@example.com");
      expect((await getFamily(db, son.uid))?.isOwner).toBe(true);
      expect((await getFamily(db, father.uid))?.isOwner).toBe(false);
      const event = (await recentEvents(db)).find((e) => e.type === "owner-by-clergy");
      expect(event).toMatchObject({ by: "clergy@example.com", hid: "hs1", personId: null });
      await expect(undoLink(db, event!.id, "clergy@example.com")).rejects.toThrow(/can't be undone/);
    });

    test("ownership can't go to someone who hasn't signed in", async () => {
      await fatherOwns();
      await expect(transferOwnershipByClergy(db, "hs1", "f2", "clergy@example.com")).rejects.toThrow(/signed in/);
      await expect(transferOwnershipByClergy(db, "nope", "f2", "clergy@example.com")).rejects.toThrow(/signed in/);
      expect((await household()).ownerUid).toBe(father.uid);
    });
  });

  describe("clergy decide requests for families with no owner", () => {
    const form = { first: "Peter", last: "Sample", dob: "2003-03-03", phone: "555-0177" };
    const mina: Actor = { uid: "uid-mina", email: "mina.sample@example.com" };

    test("a join request to a family nobody has signed in to goes to clergy; approving links and makes them the owner", async () => {
      await requestJoin(db, son, { ...form, parentEmail: father.email });
      await requestJoin(db, stranger, { ...form, parentEmail: "nobody@example.com" });
      const [request, ...rest] = await joinRequestsForClergy(db);
      expect(rest).toEqual([]);
      expect(request).toMatchObject({
        id: son.uid,
        first: "Peter",
        email: son.email,
        parentEmail: father.email,
        hid: "hs1",
        familyName: "Sample",
        archived: false,
        people: [{ id: "f3", name: "Peter Sample" }], // never the head or spouse
      });
      expect(Date.parse(request.createdAt!)).not.toBeNaN();

      await expect(decideJoinRequestByClergy(db, son.uid, { approve: true, personId: "f2" }, "clergy@example.com")).rejects.toThrow(/can't be linked/);
      await decideJoinRequestByClergy(db, son.uid, { approve: true, personId: "f3" }, "clergy@example.com");
      const h = await household();
      expect(h.people[2].uid).toBe(son.uid);
      expect(h.ownerUid).toBe(son.uid); // the first member to link owns the family
      expect(h.updatedBy).toBe("clergy@example.com");
      expect((await db.collection(C.joinRequests).doc(son.uid).get()).data()).toMatchObject({ status: "approved", decidedBy: "clergy@example.com" });
      const event = (await recentEvents(db)).find((e) => e.type === "joined-request");
      expect(event).toMatchObject({ email: son.email, by: "clergy@example.com", personId: "f3" });
      expect(await joinRequestsForClergy(db)).toEqual([]);
      await expect(decideJoinRequestByClergy(db, son.uid, { approve: true, personId: "f3" }, "clergy@example.com")).rejects.toThrow(/isn't waiting/);

      // And clergy can undo it like any other link.
      await undoLink(db, event!.id, "clergy@example.com");
      expect((await household()).people[2].uid).toBeUndefined();
      expect((await household()).ownerUid).toBeUndefined();
    });

    test("clergy decline, or add the requester as a new person; once there's an owner, the owner decides", async () => {
      await requestJoin(db, mina, { first: "Mina", last: "Sample", dob: "1998-01-01", parentEmail: father.email });
      await requestJoin(db, son, { ...form, parentEmail: father.email });
      await decideJoinRequestByClergy(db, son.uid, { approve: false }, "clergy@example.com");
      expect((await db.collection(C.joinRequests).doc(son.uid).get()).get("status")).toBe("declined");
      expect((await joinRequestsForClergy(db)).map((r) => r.id)).toEqual([mina.uid]);

      await expect(decideJoinRequestByClergy(db, mina.uid, { approve: true, relation: "spouse" }, "clergy@example.com")).rejects.toThrow(/relation/);
      await decideJoinRequestByClergy(db, mina.uid, { approve: true, relation: "daughter" }, "clergy@example.com");
      const h = await household();
      expect(h.people.at(-1)).toMatchObject({ first: "Mina", relation: "daughter", uid: mina.uid, email: mina.email });
      expect(h.ownerUid).toBe(mina.uid);

      // The family has an owner now: a new request is theirs, not clergy's.
      await requestJoin(db, stranger, { ...form, parentEmail: father.email });
      expect(await joinRequestsForClergy(db)).toEqual([]);
      expect((await listRequests(db, mina)).join.map((r) => r.id)).toEqual([stranger.uid]);
      await expect(decideJoinRequestByClergy(db, stranger.uid, { approve: false }, "clergy@example.com")).rejects.toThrow(/account holder/);
    });

    test("a transfer request left with no owner (clergy undid the owner's link) goes to clergy", async () => {
      await fatherOwns();
      const { token } = await createInvite(db, father);
      expect(await acceptInvite(db, mother, token, { personId: "f2" })).toBe("requested");
      expect(await transferRequestsForClergy(db)).toEqual([]); // the owner decides
      await expect(decideTransferByClergy(db, mother.uid, true, "clergy@example.com")).rejects.toThrow(/account holder/);

      const linked = (await recentEvents(db)).find((e) => e.type === "linked")!;
      await undoLink(db, linked.id, "clergy@example.com");
      const [request] = await transferRequestsForClergy(db);
      expect(request).toMatchObject({ id: mother.uid, email: mother.email, hid: "hs1", familyName: "Sample", personId: "f2", personName: "Nadia Sample" });
      expect(Date.parse(request.createdAt!)).not.toBeNaN();

      await decideTransferByClergy(db, mother.uid, true, "clergy@example.com");
      const h = await household();
      expect(h.people[1].uid).toBe(mother.uid);
      expect(h.ownerUid).toBe(mother.uid);
      expect((await getFamily(db, mother.uid))?.isOwner).toBe(true);
      const event = (await recentEvents(db)).find((e) => e.type === "owner-transfer");
      expect(event).toMatchObject({ email: mother.email, by: "clergy@example.com", personId: "f2" });
      const change = (await db.collection(C.changes).where("action", "==", "approve-transfer").get()).docs[0].data();
      expect(change.changes).toContainEqual({ field: "ownerUid", from: "", to: mother.uid });
      expect(await transferRequestsForClergy(db)).toEqual([]);
      await expect(decideTransferByClergy(db, mother.uid, true, "clergy@example.com")).rejects.toThrow(/isn't waiting/);
    });

    test("a declined transfer changes nothing; an archived family's request can only be declined", async () => {
      await fatherOwns();
      const { token } = await createInvite(db, father);
      await acceptInvite(db, mother, token, { personId: "f2" });
      await undoLink(db, (await recentEvents(db)).find((e) => e.type === "linked")!.id, "clergy@example.com");
      await decideTransferByClergy(db, mother.uid, false, "clergy@example.com");
      expect((await household()).people[1].uid).toBeUndefined();
      expect((await db.collection(C.transfers).doc(mother.uid).get()).get("status")).toBe("declined");

      await requestJoin(db, son, { ...form, parentEmail: father.email });
      await db.collection(C.households).doc("hs1").update({ archived: true });
      expect((await joinRequestsForClergy(db)).map((r) => [r.id, r.archived])).toEqual([[son.uid, true]]);
      await expect(decideJoinRequestByClergy(db, son.uid, { approve: true, personId: "f3" }, "clergy@example.com")).rejects.toThrow(/archived/);
      await decideJoinRequestByClergy(db, son.uid, { approve: false }, "clergy@example.com");
      expect(await joinRequestsForClergy(db)).toEqual([]);
    });

    test("name matches for clergy say when they were made", async () => {
      await linkOnSignIn(db, { uid: "uid-nadia-alt", email: "nadia.personal@example.com" }, "Nadia Sample");
      const [match] = await nameMatchesForClergy(db);
      expect(match).toMatchObject({ hid: "hs1", familyName: "Sample", personName: "Nadia Sample", email: "nadia.personal@example.com" });
      expect(Date.parse(match.createdAt!)).not.toBeNaN();
    });
  });

  describe("sessions", () => {
    async function signIn(email: string) {
      const res = await fetch(
        `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email, password: "test-password-1", returnSecureToken: true }),
        },
      );
      return (await res.json()).idToken as string;
    }

    test("a verified sign-in becomes a session cookie; signing out revokes it, even a copy", async () => {
      const auth = getAuth();
      const email = "session.test@example.com";
      const user = await auth.createUser({ email, password: "test-password-1", emailVerified: true });
      try {
        const idToken = await signIn(email);
        expect((await auth.verifyIdToken(idToken)).email_verified).toBe(true);
        const cookie = await auth.createSessionCookie(idToken, { expiresIn: 60 * 60 * 1000 });
        const copy = cookie;
        expect(await verifySession(auth, cookie)).toMatchObject({ uid: user.uid, email });

        // Revocation is recorded to the second, so sign out at least a second after signing in.
        await new Promise((r) => setTimeout(r, 1100));
        await endSession(auth, cookie);
        expect(await verifySession(auth, copy)).toBeNull();
        await expect(auth.verifySessionCookie(copy, true)).rejects.toThrow();

        // Signing in again afterwards works.
        await new Promise((r) => setTimeout(r, 1100));
        const fresh = await auth.createSessionCookie(await signIn(email), { expiresIn: 60 * 60 * 1000 });
        expect((await verifySession(auth, fresh))?.uid).toBe(user.uid);
        expect(await verifySession(auth, undefined)).toBeNull();
        expect(await verifySession(auth, "not-a-cookie")).toBeNull();
      } finally {
        await auth.deleteUser(user.uid);
      }
    });

    test("an unverified email gets no session", async () => {
      const auth = getAuth();
      const email = "unverified.test@example.com";
      const user = await auth.createUser({ email, password: "test-password-1", emailVerified: false });
      try {
        const cookie = await auth.createSessionCookie(await signIn(email), { expiresIn: 60 * 60 * 1000 });
        expect(await verifySession(auth, cookie)).toBeNull();
      } finally {
        await auth.deleteUser(user.uid);
      }
    });
  });
});
