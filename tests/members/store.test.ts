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
  decideTransfer,
  findLink,
  getFamily,
  hashToken,
  linkOnSignIn,
  listRequests,
  onboardingState,
  previewInvite,
  recentEvents,
  requestJoin,
  submitOnboarding,
  transferOwnershipByClergy,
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
      expect(await onboardingState(db, stranger.uid)).toEqual({ pendingIntake: true, pendingRequest: false, pendingTransfer: false });
    });

    test("a linked member can't onboard again", async () => {
      await fatherOwns();
      await expect(
        submitOnboarding(db, father, { people: [{ first: "G", last: "S", relation: "head", dob: "1970-01-01" }] }),
      ).rejects.toThrow(/already linked/);
    });
  });

  describe("invites", () => {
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
      expect(await onboardingState(db, mother.uid)).toEqual({ pendingIntake: false, pendingRequest: false, pendingTransfer: true });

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
      const expected = { pendingIntake: false, pendingRequest: true, pendingTransfer: false };
      expect(await onboardingState(db, son.uid)).toEqual(expected);
      expect(await onboardingState(db, stranger.uid)).toEqual(expected);

      await fatherOwns();
      expect((await listRequests(db, father)).join).toEqual([{ id: son.uid, first: "Peter", last: "Sample", email: son.email }]);

      // A linked member who isn't the owner sees nothing, and neither does another family.
      await linkOnSignIn(db, mother);
      expect(await listRequests(db, mother)).toEqual({ join: [], transfer: [] });
      await linkOnSignIn(db, { uid: "uid-samuel", email: "samuel.other@example.com" });
      expect(await listRequests(db, { uid: "uid-samuel", email: "samuel.other@example.com" })).toEqual({ join: [], transfer: [] });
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
