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
  findLink,
  getFamily,
  hashToken,
  linkOnSignIn,
  listJoinRequests,
  onboardingState,
  previewInvite,
  recentEvents,
  requestJoin,
  submitOnboarding,
  undoLink,
  updateFamily,
  type Actor,
} from "@/lib/members/store";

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

  describe("linking on sign-in", () => {
    test("one match links the person, caches the link, and leaves an undoable notice", async () => {
      expect(await linkOnSignIn(db, father)).toEqual({ status: "linked" });
      const h = await household();
      expect(h.people[0]).toMatchObject({ uid: father.uid, rank: "Deacon", email: "George.Sample@example.com" });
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

      // Clergy undo it: the person stays, the account comes off.
      await undoLink(db, event.id, "clergy@example.com");
      const after = await household();
      expect(after.people[0].uid).toBeUndefined();
      expect(after.people[0].rank).toBe("Deacon");
      expect(after.updatedBy).toBe("clergy@example.com");
      expect(await findLink(db, father.uid)).toBeNull();
      await expect(undoLink(db, event.id, "clergy@example.com")).rejects.toThrow(/already undone/);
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
      await linkOnSignIn(db, father);
      const family = await getFamily(db, father.uid);
      const json = JSON.stringify(family);
      expect(json).not.toContain("Deacon");
      expect(json).not.toContain(father.uid);
      expect(json).not.toContain("\"lat\"");
      expect(family?.canManage).toBe(true);
      expect(await getFamily(db, stranger.uid)).toBeNull();
    });

    test("the head edits the address and children, and every change is logged", async () => {
      await linkOnSignIn(db, father);
      const family = await updateFamily(db, father, {
        address: { street: "8 Fictional Ave", city: "Testville", state: "IL", zip: "60000" },
        people: [{ id: "f4", first: "Maryam" }, { id: "f2", phone: "555-0123" }],
        addChildren: [{ first: "Paul", last: "Sample", relation: "son", dob: "2023-05-05" }],
        archived: true,
      });
      expect(family.street).toBe("8 Fictional Ave");
      const h = await household();
      expect(h.archived).toBeUndefined();
      expect(h.lat).toBe(42.0);
      expect(h.people.find((p: { id: string }) => p.id === "f4").first).toBe("Maryam");
      expect(h.people).toHaveLength(5);
      expect(h.updatedBy).toBe(father.email);
      const log = (await db.collection(C.changes).where("action", "==", "edit").get()).docs[0].data();
      expect(log).toMatchObject({ hid: "hs1", uid: father.uid, by: father.email });
      expect(log.changes.map((c: { field: string }) => c.field)).toEqual(["street", "phone", "first", "added"]);
    });

    test("a son who isn't head or spouse can't edit", async () => {
      await linkOnSignIn(db, father);
      const { token } = await createInvite(db, father);
      await acceptInvite(db, son, token, { personId: "f3" });
      await expect(updateFamily(db, son, { address: { street: "Elsewhere" } })).rejects.toThrow(/head of the family/);
      await expect(createInvite(db, son)).rejects.toThrow(/head of the family/);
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
      expect(await onboardingState(db, stranger.uid)).toEqual({ pendingIntake: true, pendingRequest: false });
    });

    test("a linked member can't onboard again", async () => {
      await linkOnSignIn(db, father);
      await expect(
        submitOnboarding(db, father, { people: [{ first: "G", last: "S", relation: "head", dob: "1970-01-01" }] }),
      ).rejects.toThrow(/already linked/);
    });
  });

  describe("invites", () => {
    test("an invitee claims a listed adult, once; the token is stored only as a hash", async () => {
      await linkOnSignIn(db, father);
      const { token } = await createInvite(db, father);
      expect((await db.collection(C.invites).doc(token).get()).exists).toBe(false);
      expect((await db.collection(C.invites).doc(hashToken(token)).get()).exists).toBe(true);

      const preview = await previewInvite(db, token);
      expect(preview).toEqual({
        familyName: "Sample",
        people: [
          { id: "f2", first: "Nadia", last: "Sample" },
          { id: "f3", first: "Peter", last: "Sample" },
        ],
      });
      expect(JSON.stringify(preview)).not.toContain("Mary"); // children aren't offered

      await acceptInvite(db, son, token, { personId: "f3" });
      const h = await household();
      expect(h.people[2]).toMatchObject({ uid: son.uid, email: son.email });
      expect((await getFamily(db, son.uid))?.people.find((p) => p.me)?.id).toBe("f3");
      expect((await recentEvents(db)).map((e) => e.type)).toContain("joined-invite");

      expect(await previewInvite(db, token)).toBeNull();
      await expect(acceptInvite(db, stranger, token, { personId: "f2" })).rejects.toThrow(/expired or was already used/);
    });

    test("an invitee can add themselves, but not as head or as a child", async () => {
      await linkOnSignIn(db, father);
      const { token } = await createInvite(db, father);
      await expect(
        acceptInvite(db, stranger, token, { add: { first: "Mina", last: "Sample", relation: "head", dob: "1999-01-01" } }),
      ).rejects.toThrow();
      await expect(
        acceptInvite(db, stranger, token, { add: { first: "Mina", last: "Sample", relation: "son", dob: "2012-01-01" } }),
      ).rejects.toThrow(/adults/);
      await expect(acceptInvite(db, stranger, token, { personId: "f4" })).rejects.toThrow(/can't be linked/);
      await acceptInvite(db, stranger, token, { add: { first: "Mina", last: "Sample", relation: "son", dob: "1999-01-01" } });
      const h = await household();
      expect(h.people.at(-1)).toMatchObject({ first: "Mina", relation: "son", uid: stranger.uid, email: stranger.email });
    });

    test("expired invites don't work", async () => {
      await linkOnSignIn(db, father);
      const { token } = await createInvite(db, father);
      await db.collection(C.invites).doc(hashToken(token)).update({ expiresAt: Timestamp.fromMillis(Date.now() - 1000) });
      expect(await previewInvite(db, token)).toBeNull();
      await expect(acceptInvite(db, son, token, { personId: "f3" })).rejects.toThrow(/expired/);
    });
  });

  describe("join requests", () => {
    const form = { first: "Peter", last: "Sample", dob: "2003-03-03", phone: "555-0177" };

    test("the same answer either way; only a real family's head or spouse sees it", async () => {
      await requestJoin(db, son, { ...form, parentEmail: "GEORGE.sample@example.com" });
      await requestJoin(db, stranger, { ...form, parentEmail: "nobody@example.com" });
      expect(await onboardingState(db, son.uid)).toEqual({ pendingIntake: false, pendingRequest: true });
      expect(await onboardingState(db, stranger.uid)).toEqual({ pendingIntake: false, pendingRequest: true });

      await linkOnSignIn(db, mother);
      const requests = await listJoinRequests(db, mother);
      expect(requests).toEqual([{ id: son.uid, first: "Peter", last: "Sample", email: son.email }]);

      // The other family sees nothing.
      await linkOnSignIn(db, { uid: "uid-samuel", email: "samuel.other@example.com" });
      expect(await listJoinRequests(db, { uid: "uid-samuel", email: "samuel.other@example.com" })).toEqual([]);
    });

    test("declined, waiting and unmatched requests all look the same to the requester", async () => {
      await requestJoin(db, son, { ...form, parentEmail: father.email });
      await requestJoin(db, stranger, { ...form, parentEmail: "nobody@example.com" });
      const waiting = await onboardingState(db, son.uid);
      await linkOnSignIn(db, father);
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
      await linkOnSignIn(db, father);
      await expect(decideJoinRequest(db, father, son.uid, { approve: true, relation: "son" })).rejects.toThrow(/already joined/);
      expect((await household()).people).toHaveLength(4);
    });

    test("approving links the requester to a listed person", async () => {
      await requestJoin(db, son, { ...form, parentEmail: father.email });
      await linkOnSignIn(db, father);
      await decideJoinRequest(db, father, son.uid, { approve: true, personId: "f3" });
      expect((await household()).people[2].uid).toBe(son.uid);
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
      await linkOnSignIn(db, father);
      await decideJoinRequest(db, father, stranger.uid, { approve: true, relation: "son" });
      await decideJoinRequest(db, father, son.uid, { approve: false });
      const h = await household();
      expect(h.people.at(-1)).toMatchObject({ first: "Mina", relation: "son", uid: stranger.uid, email: stranger.email });
      expect(h.people[2].uid).toBeUndefined();
      expect((await db.collection(C.joinRequests).doc(son.uid).get()).get("status")).toBe("declined");
    });

    test("a son can't decide requests for his family", async () => {
      await requestJoin(db, stranger, { ...form, parentEmail: father.email });
      await linkOnSignIn(db, father);
      const { token } = await createInvite(db, father);
      await acceptInvite(db, son, token, { personId: "f3" });
      expect(await listJoinRequests(db, son)).toEqual([]);
      await expect(decideJoinRequest(db, son, stranger.uid, { approve: true, personId: "f2" })).rejects.toThrow(/head of the family/);
    });
  });

  describe("sessions", () => {
    test("a verified emulator sign-in becomes a session cookie that verifies", async () => {
      const auth = getAuth();
      const user = await auth.createUser({ email: "session.test@example.com", password: "test-password-1", emailVerified: true });
      const res = await fetch(
        `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email: "session.test@example.com", password: "test-password-1", returnSecureToken: true }),
        },
      );
      const { idToken } = await res.json();
      const claims = await auth.verifyIdToken(idToken);
      expect(claims.email_verified).toBe(true);
      const cookie = await auth.createSessionCookie(idToken, { expiresIn: 60 * 60 * 1000 });
      expect((await auth.verifySessionCookie(cookie, true)).uid).toBe(user.uid);
      await auth.deleteUser(user.uid);
    });
  });
});
