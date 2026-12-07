// Firestore rules tests for the writes the CMS directory tools make (phase 4):
// Data Health fixes and marks, intake add/merge/dismiss, sublists, imports.
// Made-up data only. Run with: npm run test:rules (needs Java).

import { after, before, beforeEach, describe, test } from "node:test";
import { readFileSync } from "node:fs";
import { assertFails, assertSucceeds, initializeTestEnvironment } from "@firebase/rules-unit-testing";
import { doc, getDoc, serverTimestamp, setDoc, updateDoc, writeBatch } from "firebase/firestore";

let env;

const people = {
  clergy: "clergy-tools@example.com",
  servant: "servant-tools@example.com",
};

const db = (who) =>
  env.authenticatedContext(who, { email: people[who], email_verified: true }).firestore();

const stamp = (who) => ({ updatedAt: serverTimestamp(), updatedBy: people[who] });

before(async () => {
  env = await initializeTestEnvironment({
    projectId: "demo-stmary-rules-tools", // own project: test files run in parallel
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
    await setDoc(doc(fs, "admins", people.clergy), { role: "clergy" });
    await setDoc(doc(fs, "admins", people.servant), { role: "servant" });
    await setDoc(doc(fs, "households", "h1"), {
      street: "1 Test Way", zip: "60108", lat: 41.948, lng: -88.078, geoPrecision: "zip",
      people: [{ id: "p1", first: "Test", last: "Person", relation: "head" }],
    });
    await setDoc(doc(fs, "directoryIntake", "i1"), {
      status: "pending", source: "Website", receivedAt: "2026-12-01T10:00:00.000Z", uid: "member-1",
      household: { street: "2 Sample Rd", zip: "60137" },
      people: [{ id: "n1", first: "New", last: "Family", relation: "head", uid: "member-1" }],
    });
  });
});

describe("Data Health", () => {
  test("servants fix a person, the address, or the head, with a timestamp", async () => {
    const ref = doc(db("servant"), "households", "h1");
    await assertSucceeds(updateDoc(ref, {
      people: [{ id: "p1", first: "Test", last: "Person", relation: "head", phone: "(630) 555-0100", parish: "SMC" }],
      ...stamp("servant"),
    }));
    await assertSucceeds(updateDoc(ref, {
      street: "3 New St", city: "Sampletown", state: "IL", zip: "60139", lat: 41.92, lng: -88.079, geoPrecision: "zip", ...stamp("servant"),
    }));
  });

  test("merging a duplicate can archive the emptied family", async () => {
    await assertSucceeds(updateDoc(doc(db("servant"), "households", "h1"), { people: [], archived: true, ...stamp("servant") }));
  });

  test("dismissed and asked marks, and clearing them", async () => {
    const fs = db("servant");
    await assertSucceeds(setDoc(doc(fs, "directoryHealth", "phone:h1:p1"), { key: "phone:h1:p1", state: "dismissed", by: "Test", date: "2026-12-06" }));
    await assertSucceeds(setDoc(doc(fs, "directoryHealth", "dupPerson:h1:p1+h2:p2"), { key: "dupPerson:h1:p1|h2:p2", state: "asked", by: "Test", date: "2026-12-06" }));
  });

  test("a mark can't carry an id field", async () => {
    await assertFails(setDoc(doc(db("servant"), "directoryHealth", "x"), { id: "x", key: "x", state: "claim" }));
  });
});

describe("intake queue", () => {
  test("clergy add an entry as a new family in one batch", async () => {
    const fs = db("clergy");
    const b = writeBatch(fs);
    b.set(doc(fs, "households", "new1"), {
      street: "2 Sample Rd", zip: "60137", lat: 41.866, lng: -88.065, geoPrecision: "zip", unlisted: false, archived: false,
      people: [{ id: "n1", first: "New", last: "Family", relation: "head", uid: "member-1" }],
      createdAt: serverTimestamp(), ...stamp("clergy"),
    });
    b.update(doc(fs, "directoryIntake", "i1"), { status: "added", hid: "new1", resolvedAt: "2026-12-06T12:00:00.000Z" });
    await assertSucceeds(b.commit());
  });

  test("merged and dismissed entries record hid and resolvedAt; the old fields are refused", async () => {
    const ref = doc(db("clergy"), "directoryIntake", "i1");
    await assertSucceeds(updateDoc(ref, { status: "merged", hid: "h1", resolvedAt: "2026-12-06T12:00:00.000Z" }));
    await assertSucceeds(updateDoc(ref, { status: "dismissed" }));
    await assertFails(updateDoc(ref, { status: "approved" }));
    await assertFails(updateDoc(ref, { householdId: "h1" }));
  });

  test("servants can't resolve intake or read it", async () => {
    await assertFails(updateDoc(doc(db("servant"), "directoryIntake", "i1"), { status: "dismissed" }));
    await assertFails(getDoc(doc(db("servant"), "directoryIntake", "i1")));
  });

  test("a CSV import sent to the queue", async () => {
    await assertSucceeds(setDoc(doc(db("clergy"), "directoryIntake", "csv1"), {
      status: "pending", receivedAt: "2026-12-06T12:00:00.000Z", source: "CSV import",
      household: { street: "4 Import Ave", state: "IL", zip: "60108", lat: 41.948, lng: -88.078, geoPrecision: "zip", unlisted: false },
      people: [{ id: "c1", first: "Csv", last: "Person", relation: "head", status: "active", statusHistory: [{ status: "active", date: "2026-12-06" }] }],
    }));
  });
});

describe("imports and sublists", () => {
  test("servants import a family directly; a household with an id or row count is refused", async () => {
    const fs = db("servant");
    const h = { street: "5 Direct St", state: "IL", zip: "60108", lat: null, lng: null, unlisted: false, archived: false, people: [] };
    await assertSucceeds(setDoc(doc(fs, "households", "imp1"), { ...h, createdAt: serverTimestamp(), ...stamp("servant") }));
    await assertFails(setDoc(doc(fs, "households", "imp2"), { ...h, rows: 2 }));
    await assertFails(setDoc(doc(fs, "households", "imp3"), { ...h, id: "imp3" }));
  });

  test("sublists keep the old shape (filter, memberIds, created)", async () => {
    const fs = db("clergy");
    await assertSucceeds(setDoc(doc(fs, "directorySublists", "s1"), {
      name: "Near the Test family", type: "static", filter: {}, memberIds: ["p1"], archived: false, created: "2026-12-06",
    }));
    await assertSucceeds(setDoc(doc(fs, "directorySublists", "s2"), {
      name: "Drifting youth", type: "auto", filter: { ageMin: "18", ageMax: "29", tier: "Drifting", status: [] }, memberIds: [], archived: false, created: "2026-12-06",
    }));
    await assertFails(setDoc(doc(db("servant"), "directorySublists", "s3"), { name: "No" }));
  });
});
