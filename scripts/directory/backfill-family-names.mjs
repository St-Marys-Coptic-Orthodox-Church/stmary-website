#!/usr/bin/env node
// Sets households.familyName (the head's last name) on every family that is
// missing it or has an out-of-date one. Safe to run more than once.
//
//   node scripts/directory/backfill-family-names.mjs [--project <id>] [--dry-run] [--production]
//
// Like the import, it writes to the Firestore emulator unless given both
// --production and --project.

import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { familyNameOf } from "./import-backup.mjs";

const args = process.argv.slice(2);
const flag = (f) => args.includes(f);
const project = args.includes("--project") ? args[args.indexOf("--project") + 1] : null;
if (project === "st-mary-directory") throw new Error("Refusing to touch the old st-mary-directory project.");
if (flag("--production")) {
  if (!project) throw new Error("--production needs --project <id>.");
  if (process.env.FIRESTORE_EMULATOR_HOST) throw new Error("--production was given but FIRESTORE_EMULATOR_HOST is set.");
} else {
  process.env.FIRESTORE_EMULATOR_HOST ||= "127.0.0.1:8080";
}
initializeApp({ projectId: project || "demo-stmary" });
const db = getFirestore();

const snap = await db.collection("households").get();
const changes = snap.docs
  .map((d) => ({ ref: d.ref, from: d.get("familyName"), to: familyNameOf(d.get("people")) }))
  .filter((c) => c.from !== c.to);
console.log(`${snap.size} families; ${changes.length} need a family name${flag("--dry-run") ? " (dry run: nothing written)" : ""}.`);
if (!flag("--dry-run")) {
  for (let i = 0; i < changes.length; i += 400) {
    const batch = db.batch();
    for (const c of changes.slice(i, i + 400)) batch.update(c.ref, { familyName: c.to });
    await batch.commit();
  }
  console.log(`Updated ${changes.length}.`);
}
