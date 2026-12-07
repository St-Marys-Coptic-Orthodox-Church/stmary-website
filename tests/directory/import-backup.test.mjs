// Runs scripts/directory/import-backup.mjs on a made-up backup, against the
// Firestore emulator, and checks what it wrote.
// Run with: npm run test:import (starts the emulator; needs Java).
//
// Uses its own project id, so it never touches the rules tests' data.

import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { assertSucceeds, initializeTestEnvironment } from "@firebase/rules-unit-testing";
import { collection, doc, getDoc, getDocs, setDoc } from "firebase/firestore";

const PROJECT = "demo-stmary-import";
const LOGGED_BY = "importer@example.com";
const CLERGY = "clergy@example.com";
const script = fileURLToPath(new URL("../../scripts/directory/import-backup.mjs", import.meta.url));
const fixture = fileURLToPath(new URL("./fixtures/old-backup.json", import.meta.url));

let env;
let output;
const docs = {}; // path -> data, everything the script wrote

async function readAll(fs, path) {
  const snap = await getDocs(collection(fs, path));
  return snap.docs.map((d) => ({ path: `${path}/${d.id}`, id: d.id, data: d.data() }));
}

before(async () => {
  assert.ok(process.env.FIRESTORE_EMULATOR_HOST, "run inside the Firestore emulator (npm run test:import)");
  env = await initializeTestEnvironment({
    projectId: PROJECT,
    firestore: { rules: readFileSync(new URL("../../firestore.rules", import.meta.url), "utf8") },
  });
  await env.clearFirestore();

  output = execFileSync(process.execPath, [script, fixture, "--logged-by", LOGGED_BY, "--project", PROJECT], {
    encoding: "utf8",
    env: process.env,
  });

  await env.withSecurityRulesDisabled(async (ctx) => {
    const fs = ctx.firestore();
    for (const col of ["households", "directoryTasks", "directorySublists", "directoryIntake",
      "directoryOutsiders", "directoryHealth"]) {
      for (const d of await readAll(fs, col)) docs[d.path] = d.data;
    }
    for (const h of Object.keys(docs).filter((p) => p.startsWith("households/"))) {
      for (const d of await readAll(fs, `${h}/visits`)) docs[d.path] = d.data;
      const levels = await getDoc(doc(fs, h, "pastoral", "levels"));
      if (levels.exists()) docs[`${h}/pastoral/levels`] = levels.data();
    }
    // Nothing under the old collection names, and no Jotform metadata.
    for (const old of ["tasks", "sublists", "intake", "outsiders", "health", "meta"]) {
      assert.equal((await getDocs(collection(fs, old))).size, 0, `nothing written to ${old}`);
    }
    await setDoc(doc(fs, "admins", CLERGY), { role: "clergy" });
  });
});

after(async () => {
  await env?.cleanup();
});

const paths = (prefix, suffix = "") =>
  Object.keys(docs).filter((p) => p.startsWith(prefix) && p.endsWith(suffix)).sort();

describe("import-backup", () => {
  test("prints the counts", () => {
    assert.match(output, /families\s+2 \(4 people\)/);
    assert.match(output, /visits\s+2\n/);
    assert.match(output, /engagement levels\s+2 people in 1 families/);
    assert.match(output, /directoryTasks\s+2/);
    assert.match(output, /directorySublists\s+1/);
    assert.match(output, /directoryIntake\s+3/);
    assert.match(output, /directoryOutsiders\s+1/);
    assert.match(output, /directoryHealth\s+1/);
    assert.match(output, /jotform\s+dropped/);
  });

  test("keeps document ids and renames the collections", () => {
    assert.deepEqual(paths("households/", "").filter((p) => p.split("/").length === 2),
      ["households/hTestOne", "households/hTestTwo"]);
    assert.deepEqual(paths("directoryTasks/"), ["directoryTasks/tTestOne", "directoryTasks/tTestTwo"]);
    assert.deepEqual(paths("directorySublists/"), ["directorySublists/sTestOne"]);
    assert.deepEqual(paths("directoryIntake/"), ["directoryIntake/iTestOne", "directoryIntake/iTestThree", "directoryIntake/iTestTwo"]);
    assert.deepEqual(paths("directoryOutsiders/"), ["directoryOutsiders/oTestOne"]);
    // The health id is made from the key the way the old app made it.
    assert.deepEqual(paths("directoryHealth/"), ["directoryHealth/claim:dobKid+x"]);
    for (const [p, data] of Object.entries(docs)) assert.ok(!("id" in data), `${p} has no id field`);
  });

  test("saves each family's name: the head's last name, even if everyone moved", () => {
    assert.equal(docs["households/hTestOne"].familyName, "Testfamily");
    assert.equal(docs["households/hTestTwo"].familyName, "Sample");
  });

  test("moves visits into the visits sub-collection, logged by --logged-by", () => {
    const h = docs["households/hTestOne"];
    assert.ok(!("visits" in h), "no visits array left on the household");
    assert.deepEqual(paths("households/hTestOne/visits/"),
      ["households/hTestOne/visits/vTestOne", "households/hTestOne/visits/vTestTwo"]);
    assert.deepEqual(docs["households/hTestOne/visits/vTestOne"], {
      date: "2026-10-04", type: "Home visit", personId: "pTestA", notes: "Made-up visit.",
      followUp: true, followUpDate: "2026-11-01", done: false, loggedBy: LOGGED_BY,
    });
    assert.equal(docs["households/hTestOne/visits/vTestTwo"].loggedBy, LOGGED_BY);
    assert.deepEqual(paths("households/hTestTwo/visits/"), []);
  });

  test("moves engagement tiers into pastoral/levels and off the people", () => {
    for (const p of [...docs["households/hTestOne"].people, ...docs["households/hTestTwo"].people]) {
      for (const k of ["tier", "tierDate", "tierHistory"]) assert.ok(!(k in p), `${p.id} has no ${k}`);
    }
    assert.deepEqual(docs["households/hTestOne/pastoral/levels"], {
      people: {
        pTestA: { tier: "Steady", tierDate: "2026-09-01",
          tierHistory: [{ tier: "Drifting", date: "2026-01-01" }, { tier: "Steady", date: "2026-09-01" }] },
        pTestC: { tier: "Highly engaged", tierDate: "2026-10-10",
          tierHistory: [{ tier: "Highly engaged", date: "2026-10-10" }] },
      },
    });
    // A family with no tiers set gets no levels doc.
    assert.ok(!docs["households/hTestTwo/pastoral/levels"]);
    for (const p of docs["directoryIntake/iTestOne"].people) assert.ok(!("tier" in p));
  });

  test("cleans people for the CMS without changing what they mean", () => {
    const [a, b, c] = docs["households/hTestOne"].people;
    assert.equal(a.rank, "Deacon");
    assert.equal(b.bmonth, 2, "month kept 0-based, as the old app stored it, but as a number");
    assert.equal(b.bday, 14);
    assert.ok(!("rank" in b) && !("gradeOverride" in b), "blank choices removed");
    assert.equal(c.gradeOverride, 3);
    assert.ok(!("parish" in c));
    assert.deepEqual(a.statusHistory, [{ status: "active", date: "2025-01-01" }]);
  });

  test("maps old intake statuses to the new contract", () => {
    const i = docs["directoryIntake/iTestOne"];
    assert.equal(i.status, "added");
    assert.equal(i.hid, "hTestTwo");
    assert.ok(!("householdId" in i));
    const already = docs["directoryIntake/iTestThree"];
    assert.equal(already.status, "dismissed");
    assert.equal(already.note, "Already in the directory (old app).");
  });

  test("every written document passes the rules when clergy saves it again", async () => {
    const fs = env.authenticatedContext("clergy", { email: CLERGY, email_verified: true }).firestore();
    const written = Object.entries(docs);
    assert.equal(written.length, 2 + 2 + 1 + 2 + 1 + 3 + 1 + 1);
    for (const [path, data] of written) {
      await assertSucceeds(setDoc(doc(fs, path), data));
    }
  });
});
