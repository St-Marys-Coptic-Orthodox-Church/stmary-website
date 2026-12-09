// Firestore rules tests for the text queue (textQueue): each clergy member's own texts.
// Made-up data only. Run with: npm run test:rules (needs Java).

import { after, before, beforeEach, describe, test } from "node:test";
import { readFileSync } from "node:fs";
import { assertFails, assertSucceeds, initializeTestEnvironment } from "@firebase/rules-unit-testing";
import {
  collection, deleteDoc, doc, getDoc, getDocs, query, serverTimestamp, setDoc, Timestamp, updateDoc, where,
} from "firebase/firestore";

let env;

const people = {
  priest: "priest-texts@example.com",
  other: "other-clergy-texts@example.com",
  servant: "servant-texts@example.com",
  admin: "admin-texts@example.com",
};

const db = (who) =>
  env.authenticatedContext(who, { email: people[who], email_verified: true }).firestore();

const text = (owner, extra = {}) => ({
  owner, toName: "Test Person", phone: "(630) 555-0100", body: "Happy birthday",
  sendAt: Timestamp.fromDate(new Date("2026-12-25T08:00:00Z")), status: "scheduled", source: "manual",
  attempts: 0, createdAt: serverTimestamp(), updatedAt: serverTimestamp(), ...extra,
});

before(async () => {
  env = await initializeTestEnvironment({
    projectId: "demo-stmary-rules-texts", // own project: test files run in parallel
    firestore: { rules: readFileSync(new URL("../../firestore.rules", import.meta.url), "utf8") },
  });
});

after(async () => {
  await env?.cleanup();
});

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const fs = ctx.firestore();
    await setDoc(doc(fs, "admins", people.priest), { role: "clergy" });
    await setDoc(doc(fs, "admins", people.other), { role: "clergy" });
    await setDoc(doc(fs, "admins", people.servant), { role: "servant" });
    await setDoc(doc(fs, "admins", people.admin), { role: "admin" });
    await setDoc(doc(fs, "textQueue", "t1"), { ...text(people.priest), createdAt: Timestamp.now(), updatedAt: Timestamp.now() });
  });
});

describe("text queue", () => {
  test("the owner lists, reads, adds, changes and deletes their own texts", async () => {
    const fs = db("priest");
    await assertSucceeds(getDocs(query(collection(fs, "textQueue"), where("owner", "==", people.priest))));
    await assertSucceeds(getDoc(doc(fs, "textQueue", "t1")));
    await assertSucceeds(setDoc(doc(fs, "textQueue", "t2"), text(people.priest)));
    await assertSucceeds(updateDoc(doc(fs, "textQueue", "t1"), {
      status: "sent", sentAt: serverTimestamp(), updatedAt: serverTimestamp(),
    }));
    await assertSucceeds(updateDoc(doc(fs, "textQueue", "t2"), { lateOk: true, updatedAt: serverTimestamp() }));
    await assertSucceeds(deleteDoc(doc(fs, "textQueue", "t2")));
  });

  test("other clergy, admins and servants can't see or touch someone else's texts", async () => {
    for (const who of ["other", "admin", "servant"]) {
      const fs = db(who);
      await assertFails(getDoc(doc(fs, "textQueue", "t1")));
      await assertFails(getDocs(collection(fs, "textQueue")));
      await assertFails(updateDoc(doc(fs, "textQueue", "t1"), { status: "cancelled" }));
      await assertFails(deleteDoc(doc(fs, "textQueue", "t1")));
    }
  });

  test("a list without the owner filter is refused, even for the owner", async () => {
    await assertFails(getDocs(collection(db("priest"), "textQueue")));
  });

  test("nobody adds a text in someone else's name, or hands one over", async () => {
    await assertFails(setDoc(doc(db("other"), "textQueue", "t3"), text(people.priest)));
    await assertFails(setDoc(doc(db("servant"), "textQueue", "t3"), text(people.servant)));
    await assertFails(updateDoc(doc(db("priest"), "textQueue", "t1"), { owner: people.other }));
  });

  test("a sent text stays sent and its content can't change, though it can be deleted", async () => {
    const fs = db("priest");
    await assertSucceeds(updateDoc(doc(fs, "textQueue", "t1"), { status: "sent", sentAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(fs, "textQueue", "t1"), { status: "scheduled" }));
    await assertFails(updateDoc(doc(fs, "textQueue", "t1"), { status: "cancelled" }));
    await assertFails(updateDoc(doc(fs, "textQueue", "t1"), { body: "Edited after send" }));
    await assertFails(updateDoc(doc(fs, "textQueue", "t1"), { phone: "(630) 555-0199" }));
    await assertSucceeds(updateDoc(doc(fs, "textQueue", "t1"), { status: "sent", sentAt: serverTimestamp() }));
    await assertSucceeds(deleteDoc(doc(fs, "textQueue", "t1")));
  });

  test("an in-flight claimed text can only be marked sent until stuck (>30 minutes)", async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      const fs = ctx.firestore();
      await setDoc(doc(fs, "textQueue", "c_fresh"), {
        ...text(people.priest), status: "claimed", claimedAt: Timestamp.now(), createdAt: Timestamp.now(), updatedAt: Timestamp.now(),
      });
      await setDoc(doc(fs, "textQueue", "c_stuck"), {
        ...text(people.priest), status: "claimed", claimedAt: Timestamp.fromMillis(Date.now() - 31 * 60_000),
        createdAt: Timestamp.now(), updatedAt: Timestamp.now(),
      });
      await setDoc(doc(fs, "textQueue", "c_null"), {
        ...text(people.priest), status: "claimed", claimedAt: null, createdAt: Timestamp.now(), updatedAt: Timestamp.now(),
      });
    });

    const fs = db("priest");
    await assertFails(updateDoc(doc(fs, "textQueue", "c_fresh"), { status: "scheduled", claimedAt: null }));
    await assertFails(updateDoc(doc(fs, "textQueue", "c_fresh"), { status: "cancelled" }));
    await assertFails(updateDoc(doc(fs, "textQueue", "c_fresh"), { body: "Changed while sending" }));
    await assertSucceeds(updateDoc(doc(fs, "textQueue", "c_fresh"), { status: "sent", sentAt: serverTimestamp() }));

    await assertSucceeds(updateDoc(doc(fs, "textQueue", "c_stuck"), { status: "scheduled", claimedAt: null, lateOk: true }));
    await assertSucceeds(updateDoc(doc(fs, "textQueue", "c_null"), { status: "cancelled" }));
  });

  test("admins can manage their own queue too", async () => {
    const fs = db("admin");
    await assertSucceeds(setDoc(doc(fs, "textQueue", "a1"), text(people.admin)));
    await assertSucceeds(getDocs(query(collection(fs, "textQueue"), where("owner", "==", people.admin))));
    await assertSucceeds(updateDoc(doc(fs, "textQueue", "a1"), { lateOk: true }));
    await assertSucceeds(deleteDoc(doc(fs, "textQueue", "a1")));
  });

  test("texts must be well formed", async () => {
    const fs = db("priest");
    await assertFails(setDoc(doc(fs, "textQueue", "x1"), text(people.priest, { status: "queued" })));
    await assertFails(setDoc(doc(fs, "textQueue", "x2"), text(people.priest, { body: "" })));
    await assertFails(setDoc(doc(fs, "textQueue", "x3"), text(people.priest, { body: "x".repeat(2001) })));
    await assertFails(setDoc(doc(fs, "textQueue", "x4"), text(people.priest, { sendAt: "2026-12-25" })));
    await assertFails(setDoc(doc(fs, "textQueue", "x5"), text(people.priest, { extra: true })));
    await assertFails(setDoc(doc(fs, "textQueue", "x6"), text(people.priest, { phone: "" })));
  });
});

describe("sender devices", () => {
  const hash = "a".repeat(64);
  const device = (owner) => ({ owner, name: "Mac mini", createdAt: serverTimestamp() });

  test("clergy add, see and remove their own devices by key hash", async () => {
    const fs = db("priest");
    await assertSucceeds(setDoc(doc(fs, "textDevices", hash), device(people.priest)));
    await assertSucceeds(getDocs(query(collection(fs, "textDevices"), where("owner", "==", people.priest))));
    await assertSucceeds(deleteDoc(doc(fs, "textDevices", hash)));
  });

  test("devices can't be changed, taken over, or made with a bad id", async () => {
    await env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), "textDevices", hash), { owner: people.priest, name: "Mac mini" }));
    await assertFails(updateDoc(doc(db("priest"), "textDevices", hash), { name: "Renamed" }));
    await assertFails(getDoc(doc(db("other"), "textDevices", hash)));
    await assertFails(deleteDoc(doc(db("other"), "textDevices", hash)));
    await assertFails(setDoc(doc(db("other"), "textDevices", "b".repeat(64)), device(people.priest)));
    await assertFails(setDoc(doc(db("servant"), "textDevices", "c".repeat(64)), device(people.servant)));
    await assertFails(setDoc(doc(db("priest"), "textDevices", "not-a-hash"), device(people.priest)));
  });

  test("a new device's dates are the server's: added now, never checked in", async () => {
    const fs = db("priest");
    const past = Timestamp.fromDate(new Date("2020-01-01T00:00:00Z"));
    await assertFails(setDoc(doc(fs, "textDevices", "d".repeat(64)), { ...device(people.priest), createdAt: past }));
    await assertFails(setDoc(doc(fs, "textDevices", "e".repeat(64)), { owner: people.priest, name: "Mac mini" }));
    await assertFails(setDoc(doc(fs, "textDevices", "f".repeat(64)), { ...device(people.priest), lastSeenAt: serverTimestamp() }));
  });
});
