// Firestore rules tests for roles and the parish directory.
// Run with: npm run test:rules (starts the Firestore emulator; needs Java).

import { after, before, beforeEach, describe, test } from "node:test";
import { readFileSync } from "node:fs";
import { assertFails, assertSucceeds, initializeTestEnvironment } from "@firebase/rules-unit-testing";
import { collectionGroup, deleteDoc, doc, getDoc, getDocs, setDoc } from "firebase/firestore";

let env;

const people = {
  legacy: "legacy@example.com", // admin doc with no role: counts as admin
  admin: "admin@example.com",
  clergy: "clergy@example.com",
  servant: "servant@example.com",
  stranger: "stranger@example.com",
};

const db = (who) =>
  env.authenticatedContext(who, { email: people[who], email_verified: true }).firestore();

before(async () => {
  env = await initializeTestEnvironment({
    projectId: "demo-stmary-rules",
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
    await setDoc(doc(fs, "admins", people.legacy), { name: "Before roles" });
    await setDoc(doc(fs, "admins", people.admin), { role: "admin" });
    await setDoc(doc(fs, "admins", people.clergy), { role: "clergy" });
    await setDoc(doc(fs, "admins", people.servant), { role: "servant" });
    await setDoc(doc(fs, "households", "h1"), { street: "1 Main St", people: [{ id: "p1", first: "Mina" }] });
    await setDoc(doc(fs, "households", "h1", "visits", "v1"), {
      date: "2026-12-01", type: "Home visit", notes: "Private", loggedBy: people.clergy,
    });
    await setDoc(doc(fs, "households", "h1", "pastoral", "levels"), {
      people: { p1: { tier: "Steady", tierDate: "2026-11-01", tierHistory: [] } },
    });
    await setDoc(doc(fs, "settings", "site"), { address: "x" });
  });
});

describe("admins and roles", () => {
  test("an admin listed before roles existed keeps full access", async () => {
    await assertSucceeds(setDoc(doc(db("legacy"), "settings", "site"), { address: "y" }));
    await assertSucceeds(getDoc(doc(db("legacy"), "households", "h1", "visits", "v1")));
  });

  test("only admins edit website content", async () => {
    await assertSucceeds(setDoc(doc(db("admin"), "settings", "site"), { address: "y" }));
    await assertFails(setDoc(doc(db("clergy"), "settings", "site"), { address: "y" }));
    await assertFails(setDoc(doc(db("servant"), "settings", "site"), { address: "y" }));
  });

  test("only admins manage the admin list", async () => {
    await assertSucceeds(setDoc(doc(db("admin"), "admins", "new@example.com"), { role: "servant" }));
    await assertFails(setDoc(doc(db("clergy"), "admins", "new@example.com"), { role: "servant" }));
    await assertFails(setDoc(doc(db("clergy"), "admins", people.clergy), { role: "admin" }));
  });

  test("a role must be one of the three", async () => {
    await assertFails(setDoc(doc(db("admin"), "admins", "new@example.com"), { role: "owner" }));
  });

  test("an admin can't demote themselves", async () => {
    await assertFails(setDoc(doc(db("admin"), "admins", people.admin), { role: "clergy" }));
    await assertSucceeds(setDoc(doc(db("admin"), "admins", people.admin), { role: "admin", name: "Me" }));
  });

  test("everyone can still read their own admin doc to sign in", async () => {
    await assertSucceeds(getDoc(doc(db("servant"), "admins", people.servant)));
    await assertSucceeds(getDoc(doc(db("stranger"), "admins", people.stranger)));
  });
});

describe("households", () => {
  test("servants, clergy and admins read and edit families", async () => {
    for (const who of ["servant", "clergy", "admin"]) {
      await assertSucceeds(getDoc(doc(db(who), "households", "h1")));
      await assertSucceeds(setDoc(doc(db(who), "households", "h1"), { street: "2 Main St", people: [] }));
    }
  });

  test("strangers and signed-out visitors can't read families", async () => {
    await assertFails(getDoc(doc(db("stranger"), "households", "h1")));
    await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), "households", "h1")));
  });

  test("unknown fields are refused", async () => {
    await assertFails(setDoc(doc(db("admin"), "households", "h1"), { street: "x", tier: "Steady" }));
  });

  test("servants can't delete families", async () => {
    await assertFails(deleteDoc(doc(db("servant"), "households", "h1")));
    await assertSucceeds(deleteDoc(doc(db("clergy"), "households", "h1")));
  });
});

describe("pastoral data", () => {
  test("servants can't read visits or engagement levels", async () => {
    await assertFails(getDoc(doc(db("servant"), "households", "h1", "visits", "v1")));
    await assertFails(getDoc(doc(db("servant"), "households", "h1", "pastoral", "levels")));
  });

  test("clergy read and write visits and levels", async () => {
    await assertSucceeds(getDoc(doc(db("clergy"), "households", "h1", "visits", "v1")));
    await assertSucceeds(getDoc(doc(db("clergy"), "households", "h1", "pastoral", "levels")));
    await assertSucceeds(setDoc(doc(db("clergy"), "households", "h1", "pastoral", "levels"), {
      people: { p1: { tier: "Drifting", tierDate: "2026-12-07", tierHistory: [] } },
    }));
  });

  test("a visit records who logged it, and that can't be faked or changed", async () => {
    const visit = { date: "2026-12-07", type: "Phone call" };
    await assertSucceeds(setDoc(doc(db("clergy"), "households", "h1", "visits", "v2"), { ...visit, loggedBy: people.clergy }));
    await assertFails(setDoc(doc(db("clergy"), "households", "h1", "visits", "v3"), { ...visit, loggedBy: people.admin }));
    await assertFails(setDoc(doc(db("admin"), "households", "h1", "visits", "v1"), { ...visit, loggedBy: people.admin }));
  });

  test("a visit needs a known type and a real date", async () => {
    await assertFails(setDoc(doc(db("clergy"), "households", "h1", "visits", "v4"), { date: "yesterday", type: "Phone call", loggedBy: people.clergy }));
    await assertFails(setDoc(doc(db("clergy"), "households", "h1", "visits", "v4"), { date: "2026-12-07", type: "Dinner", loggedBy: people.clergy }));
  });

  test("clergy and admins can read all visits and levels at once; servants can't", async () => {
    for (const who of ["clergy", "admin", "legacy"]) {
      await assertSucceeds(getDocs(collectionGroup(db(who), "visits")));
      await assertSucceeds(getDocs(collectionGroup(db(who), "pastoral")));
    }
    for (const who of ["servant", "stranger"]) {
      await assertFails(getDocs(collectionGroup(db(who), "visits")));
      await assertFails(getDocs(collectionGroup(db(who), "pastoral")));
    }
    await assertFails(getDocs(collectionGroup(env.unauthenticatedContext().firestore(), "visits")));
  });

  test("collection-group access is read-only", async () => {
    await assertFails(setDoc(doc(db("clergy"), "elsewhere", "x", "visits", "v1"),
      { date: "2026-12-07", type: "Phone call", loggedBy: people.clergy }));
  });

  test("only one pastoral doc, named levels", async () => {
    await assertFails(setDoc(doc(db("clergy"), "households", "h1", "pastoral", "other"), { people: {} }));
  });
});

describe("other directory collections", () => {
  const samples = {
    directoryTasks: { text: "Call the family", done: false },
    directorySublists: { name: "Sunday School 3rd to 5th" },
    directoryIntake: { status: "pending", source: "Website", people: [] },
    directoryOutsiders: { name: "A visitor", status: "open" },
  };

  test("clergy only: tasks, sublists, intake, outsiders", async () => {
    for (const [col, data] of Object.entries(samples)) {
      await assertSucceeds(setDoc(doc(db("clergy"), col, "x"), data));
      await assertFails(setDoc(doc(db("servant"), col, "y"), data));
      await assertFails(getDoc(doc(db("servant"), col, "x")));
    }
  });

  test("servants can claim and dismiss Data Health items", async () => {
    await assertSucceeds(setDoc(doc(db("servant"), "directoryHealth", "claim:dobKid"), { key: "claim:dobKid", state: "claim", by: "Mina" }));
    await assertFails(setDoc(doc(db("stranger"), "directoryHealth", "claim:x"), { key: "claim:x", state: "claim" }));
  });
});
