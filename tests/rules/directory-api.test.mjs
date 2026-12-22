// Firestore rules tests for the directory API: apps' keys (directoryApiKeys) and the
// corrections they suggest (directoryRequests). Made-up data only. Run with: npm run test:rules (needs Java).

import { after, before, beforeEach, describe, test } from "node:test";
import { readFileSync } from "node:fs";
import { assertFails, assertSucceeds, initializeTestEnvironment } from "@firebase/rules-unit-testing";
import { collection, deleteDoc, doc, getDoc, getDocs, serverTimestamp, setDoc, Timestamp, updateDoc } from "firebase/firestore";

let env;

const people = {
  priest: "priest-api@example.com",
  servant: "servant-api@example.com",
  admin: "admin-api@example.com",
  stranger: "stranger-api@example.com",
};
const db = (who) => env.authenticatedContext(who, { email: people[who], email_verified: true }).firestore();
const hash = "a".repeat(64);
const key = (extra = {}) => ({
  name: "Deacons app", scope: "deacons", fields: ["phone", "email"], canRequest: true,
  createdBy: people.admin, createdAt: serverTimestamp(), ...extra,
});
const request = {
  hid: "f1", personId: "p1", personName: "Test Person", changes: { phone: "(630) 555-0199" }, before: { phone: "(630) 555-0100" },
  note: "", reportedBy: "Someone", app: "Deacons app", keyId: hash, status: "pending", createdAt: Timestamp.now(),
};
const approve = (who, extra = {}) => ({
  status: "approved", decidedBy: people[who], decidedAt: serverTimestamp(),
  applied: request.changes, replaced: request.before, ...extra,
});

before(async () => {
  env = await initializeTestEnvironment({
    projectId: "demo-stmary-rules-api", // own project: test files run in parallel
    firestore: { rules: readFileSync(new URL("../../firestore.rules", import.meta.url), "utf8") },
  });
});
after(async () => { await env?.cleanup(); });

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const fs = ctx.firestore();
    await setDoc(doc(fs, "admins", people.priest), { role: "clergy" });
    await setDoc(doc(fs, "admins", people.servant), { role: "servant" });
    await setDoc(doc(fs, "admins", people.admin), { role: "admin" });
    await setDoc(doc(fs, "directoryRequests", "r1"), request);
  });
});

describe("app keys", () => {
  test("admins add, list and remove keys", async () => {
    const fs = db("admin");
    await assertSucceeds(setDoc(doc(fs, "directoryApiKeys", hash), key()));
    await assertSucceeds(getDocs(collection(fs, "directoryApiKeys")));
    await assertSucceeds(deleteDoc(doc(fs, "directoryApiKeys", hash)));
    await assertSucceeds(setDoc(doc(fs, "directoryApiKeys", hash), key({ scope: "everyone", fields: [], canRequest: false })));
    await assertSucceeds(setDoc(doc(fs, "directoryApiKeys", "d".repeat(64)),
      key({ fields: ["phone", "email", "address", "birthday", "rank", "parish", "relation"] })));
  });

  test("nobody else reads, adds or removes them", async () => {
    await assertSucceeds(setDoc(doc(db("admin"), "directoryApiKeys", hash), key()));
    for (const who of ["priest", "servant", "stranger"]) {
      const ref = doc(db(who), "directoryApiKeys", hash);
      await assertFails(getDoc(ref));
      await assertFails(deleteDoc(ref));
      await assertFails(setDoc(doc(db(who), "directoryApiKeys", "b".repeat(64)), key({ createdBy: people[who] })));
    }
  });

  test("a key can't be changed, or made with a bad shape", async () => {
    const fs = db("admin");
    await assertSucceeds(setDoc(doc(fs, "directoryApiKeys", hash), key()));
    await assertFails(updateDoc(doc(fs, "directoryApiKeys", hash), { scope: "everyone" }));
    const other = doc(fs, "directoryApiKeys", "c".repeat(64));
    for (const bad of [{ scope: "all" }, { fields: ["visits"] }, { fields: ["*"] }, { fields: "phone" }, { canRequest: "yes" }, { name: "" },
      { createdBy: people.priest }, { createdAt: Timestamp.fromMillis(0) }, { lastUsedAt: serverTimestamp() }, { key: "secret" }])
      await assertFails(setDoc(other, key(bad)));
    await assertFails(setDoc(doc(fs, "directoryApiKeys", "plain-key"), key()));
  });
});

describe("suggested corrections", () => {
  test("clergy and admins read and decide them; nobody else does", async () => {
    await assertSucceeds(getDocs(collection(db("priest"), "directoryRequests")));
    for (const who of ["servant", "stranger"]) {
      await assertFails(getDoc(doc(db(who), "directoryRequests", "r1")));
      await assertFails(updateDoc(doc(db(who), "directoryRequests", "r1"), approve(who)));
    }
    await assertSucceeds(updateDoc(doc(db("priest"), "directoryRequests", "r1"), approve("priest")));
  });

  test("a decision is final, and made under your own name", async () => {
    const ref = doc(db("admin"), "directoryRequests", "r1");
    await assertFails(updateDoc(ref, approve("priest")));
    await assertFails(updateDoc(ref, approve("admin", { decidedAt: Timestamp.fromMillis(0) })));
    await assertFails(updateDoc(ref, approve("admin", { status: "pending" })));
    await assertFails(updateDoc(ref, { status: "approved", decidedBy: people.admin, decidedAt: serverTimestamp() }));
    await assertSucceeds(updateDoc(ref, { status: "rejected", decidedBy: people.admin, decidedAt: serverTimestamp(), reason: "Old number" }));
    await assertFails(updateDoc(ref, approve("admin")));
  });

  test("what the app sent can't be rewritten, added or deleted", async () => {
    const fs = db("admin");
    await assertFails(updateDoc(doc(fs, "directoryRequests", "r1"), approve("admin", { changes: {} })));
    await assertFails(updateDoc(doc(fs, "directoryRequests", "r1"), approve("admin", { reportedBy: "Someone else" })));
    await assertFails(setDoc(doc(fs, "directoryRequests", "r2"), request));
    await assertFails(deleteDoc(doc(fs, "directoryRequests", "r1")));
  });
});
