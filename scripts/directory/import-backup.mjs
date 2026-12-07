#!/usr/bin/env node
// Moves the old parish directory app's "Full backup (JSON)" into this
// project's Firestore, in the shape firestore.rules and
// cms/src/directory/types.ts expect.
//
//   node scripts/directory/import-backup.mjs <backup.json> --logged-by <email>
//        [--project <id>] [--dry-run] [--production]
//
// By default it writes to the Firestore emulator (FIRESTORE_EMULATOR_HOST, or
// 127.0.0.1:8080 if that isn't set) under the project "demo-stmary". It only
// writes to a real project when given --production AND --project.
//
// What it does, per the old app's export (exportJSON) and restore (doRestore):
//   households  -> households, same IDs. Each household's `visits` array moves
//                  to households/{id}/visits/{visitId}, with loggedBy set to
//                  --logged-by (old visits have no author). Each person's
//                  tier, tierDate and tierHistory move to
//                  households/{id}/pastoral/levels, keyed by person id.
//   tasks       -> directoryTasks       sublists -> directorySublists
//   intake      -> directoryIntake      outsiders -> directoryOutsiders
//   health      -> directoryHealth (doc ID made from the key, as the old app did)
//   jotform     -> dropped
// Records are added or replaced; nothing already in Firestore is deleted.

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const VISIT_TYPES = ["Home visit", "Communion", "Hospital", "Phone call", "Meeting at church", "Other"];
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const TIER_KEYS = ["tier", "tierDate", "tierHistory"];

// The family name saved on each household: the head's last name, else the
// first current member's. Same rule as familyNameOf in lib/members/logic.ts and
// cms/src/directory/people.ts.
export function familyNameOf(people) {
  const ps = people ?? [];
  const current = (p) => p && p.status !== "reposed" && p.status !== "moved";
  const head = ps.find((p) => p?.relation === "head" && current(p)) ?? ps.find(current) ?? ps[0];
  return head?.last || "Family";
}

// Fields each collection may hold, from firestore.rules. Anything else in the
// backup is dropped (and reported), because one unknown field makes every
// later save of that document fail the rules.
const ALLOWED = {
  households: ["street", "city", "state", "zip", "lat", "lng", "geoPrecision", "archived", "unlisted",
    "people", "createdAt", "updatedAt", "updatedBy", "familyName"],
  visits: ["date", "type", "personId", "notes", "followUp", "followUpDate", "done", "loggedBy"],
  directoryTasks: ["text", "due", "hid", "done", "doneAt", "doneBy", "by", "createdAt"],
  directoryIntake: ["household", "people", "status", "source", "receivedAt", "jotformId", "uid", "resolvedAt", "hid", "note"],
  directoryOutsiders: ["name", "phone", "note", "status", "hid", "events", "source", "street", "city", "state", "zip",
    "createdAt", "resolvedAt", "by"],
  directoryHealth: ["key", "state", "by", "date"],
};

// The old app's health doc ID: doRestore's and hSet's sanitizer, unchanged.
export const healthId = (key) => String(key).replace(/[^A-Za-z0-9_\-.~:@+|]/g, "_").replace(/\|/g, "+");

const randomId = () => Math.random().toString(36).slice(2, 9) + Date.now().toString(36);
const clone = (x) => JSON.parse(JSON.stringify(x));
const isEmail = (s) => typeof s === "string" && /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(s);

function pick(data, allowed, where, warn) {
  const out = {};
  for (const [k, v] of Object.entries(data)) {
    if (allowed.includes(k)) out[k] = v;
    else if (k !== "id") warn(`${where}: dropped field "${k}"`);
  }
  return out;
}

function toNumberOrNull(v) {
  if (v === "" || v === null || v === undefined) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/**
 * One person, cleaned for the CMS: no engagement fields, and the old app's ""
 * for "not set" removed from fields the CMS shows as choices or numbers.
 */
function cleanPerson(p) {
  const out = { ...p };
  for (const k of TIER_KEYS) delete out[k];
  for (const k of ["relation", "sex", "rank", "parish", "ageGroup", "status"]) {
    if (out[k] === "" || out[k] === null) delete out[k];
  }
  for (const k of ["bmonth", "bday", "gradeOverride"]) {
    if (k in out) {
      const n = toNumberOrNull(out[k]);
      if (n === null) delete out[k];
      else out[k] = n;
    }
  }
  return out;
}

const hasLevel = (p) => Boolean(p.tier) || Boolean(p.tierDate) || (Array.isArray(p.tierHistory) && p.tierHistory.length > 0);

/**
 * Turns a backup into a list of Firestore writes. Pure: reads nothing, writes
 * nothing, so it can be checked on its own.
 */
export function planImport(backup, { loggedBy }) {
  if (!backup || !Array.isArray(backup.households)) throw new Error("That file isn't a directory backup (no households list).");
  const writes = [];
  const warnings = [];
  const warn = (m) => warnings.push(m);
  const counts = {
    households: 0, people: 0, visits: 0, visitsSkipped: 0, levelsDocs: 0, peopleWithLevels: 0,
    directoryTasks: 0, directorySublists: 0, directoryIntake: 0, directoryOutsiders: 0, directoryHealth: 0,
    jotformDropped: backup.jotform ? 1 : 0,
  };

  const visitCount = backup.households.reduce((n, h) => n + (Array.isArray(h?.visits) ? h.visits.length : 0), 0);
  if (visitCount && !isEmail(loggedBy)) {
    throw new Error("The backup has visits: give --logged-by with a lowercase email to record as their author.");
  }

  for (const raw of backup.households) {
    if (!raw || !raw.id) { warn("A household without an id was skipped."); continue; }
    const hid = String(raw.id);
    const h = clone(raw);
    const where = `households/${hid}`;

    const levels = {};
    const people = (Array.isArray(h.people) ? h.people : []).map((p0) => {
      const p = { ...p0 };
      if (!p.id) { p.id = randomId(); warn(`${where}: a person had no id; gave them ${p.id}`); }
      if (hasLevel(p)) {
        levels[p.id] = {
          tier: p.tier || "",
          tierDate: p.tierDate || "",
          tierHistory: Array.isArray(p.tierHistory) ? p.tierHistory : [],
        };
      }
      return cleanPerson(p);
    });
    if (people.length > 60) warn(`${where}: ${people.length} people; the rules allow 60`);

    const data = pick(h, ALLOWED.households, where, (m) => { if (!m.endsWith('"visits"')) warn(m); });
    data.people = people;
    data.familyName = familyNameOf(people);
    for (const k of ["lat", "lng"]) if (k in data) data[k] = toNumberOrNull(data[k]);
    writes.push({ path: where, data });
    counts.households++;
    counts.people += people.length;

    if (Object.keys(levels).length) {
      writes.push({ path: `${where}/pastoral/levels`, data: { people: levels } });
      counts.levelsDocs++;
      counts.peopleWithLevels += Object.keys(levels).length;
    }

    for (const v0 of Array.isArray(h.visits) ? h.visits : []) {
      if (!v0) continue;
      const vid = v0.id ? String(v0.id) : randomId();
      const v = pick(v0, ALLOWED.visits, `${where}/visits/${vid}`, warn);
      v.date = typeof v.date === "string" ? v.date.slice(0, 10) : "";
      if (!DAY.test(v.date)) {
        warn(`${where}/visits/${vid}: skipped, its date "${v0.date}" isn't a date`);
        counts.visitsSkipped++;
        continue;
      }
      if (!VISIT_TYPES.includes(v.type)) {
        warn(`${where}/visits/${vid}: type "${v.type}" isn't known; saved as "Other" with the old type in the notes`);
        v.notes = `(${v.type || "no type"}) ${v.notes || ""}`.trim();
        v.type = "Other";
      }
      if (typeof v.followUpDate === "string" && v.followUpDate && !DAY.test(v.followUpDate)) {
        v.followUpDate = v.followUpDate.slice(0, 10);
        if (!DAY.test(v.followUpDate)) v.followUpDate = "";
      }
      v.loggedBy = loggedBy;
      writes.push({ path: `${where}/visits/${vid}`, data: v });
      counts.visits++;
    }
  }

  const simple = (list, collection, transform) => {
    for (const raw of Array.isArray(list) ? list : []) {
      if (!raw) continue;
      const id = collection === "directoryHealth" ? (raw.key ? healthId(raw.key) : raw.id) : raw.id;
      if (!id) { warn(`${collection}: a record without an id was skipped`); continue; }
      const where = `${collection}/${id}`;
      let data = clone(raw);
      delete data.id;
      if (transform) data = transform(data, where);
      if (ALLOWED[collection]) data = pick(data, ALLOWED[collection], where, warn);
      writes.push({ path: where, data });
      counts[collection]++;
    }
  };

  simple(backup.tasks, "directoryTasks");
  simple(backup.sublists, "directorySublists", (d, where) => {
    if (Object.keys(d).length > 40) warn(`${where}: more than 40 fields; the rules will refuse edits`);
    if (!d.name) warn(`${where}: has no name; the rules will refuse edits until it gets one`);
    return d;
  });
  simple(backup.intake, "directoryIntake", (d, where) => {
    // The old app marked an accepted form "approved" with householdId; the
    // new data contract calls these "added" and hid.
    if (d.status === "approved") d.status = "added";
    // A later version of the old app closed forms for families already in the
    // directory as "inDirectory", with no family link. The new contract has no
    // such status, so they become dismissed, with a note saying why.
    if (d.status === "inDirectory") {
      d.status = "dismissed";
      d.note = [d.note, "Already in the directory (old app)."].filter(Boolean).join(" ");
    }
    // Any other status the rules don't know would block edits; flag it.
    if (d.status && !["pending", "added", "merged", "dismissed"].includes(d.status)) {
      warn(`${where}: unknown status "${d.status}"; the rules will refuse edits`);
    }
    if (d.householdId && !d.hid) d.hid = d.householdId;
    delete d.householdId;
    if (Array.isArray(d.people)) d.people = d.people.map(cleanPerson);
    return d;
  });
  simple(backup.outsiders, "directoryOutsiders");
  simple(backup.health, "directoryHealth");

  return { writes, counts, warnings };
}

/** Writes the plan in batches of 400, as the old app's restore did. */
export async function applyImport(db, writes) {
  for (let i = 0; i < writes.length; i += 400) {
    const batch = db.batch();
    for (const { path, data } of writes.slice(i, i + 400)) batch.set(db.doc(path), data);
    await batch.commit();
  }
}

function parseArgs(argv) {
  const args = { file: null, loggedBy: null, project: null, production: false, dryRun: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--logged-by") args.loggedBy = String(argv[++i] ?? "").toLowerCase();
    else if (a === "--project") args.project = argv[++i] ?? null;
    else if (a === "--production") args.production = true;
    else if (a === "--dry-run") args.dryRun = true;
    else if (a === "--help" || a === "-h") args.help = true;
    else if (!a.startsWith("--") && !args.file) args.file = a;
    else throw new Error(`Unknown argument: ${a}`);
  }
  return args;
}

const USAGE = "Usage: node scripts/directory/import-backup.mjs <backup.json> --logged-by <email> [--project <id>] [--dry-run] [--production]";

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help || !args.file) { console.log(USAGE); process.exit(args.help ? 0 : 1); }

  // The old directory's own project is never a target.
  if (args.project === "st-mary-directory") throw new Error("Refusing to write to the old st-mary-directory project.");

  let projectId;
  if (args.production) {
    if (!args.project) throw new Error("--production needs --project <id>, so the target is never a guess.");
    if (process.env.FIRESTORE_EMULATOR_HOST) {
      throw new Error("--production was given but FIRESTORE_EMULATOR_HOST is set. Unset it, or drop --production.");
    }
    projectId = args.project;
  } else {
    // Default: the emulator. Without --production nothing can reach a real project.
    process.env.FIRESTORE_EMULATOR_HOST ||= "127.0.0.1:8080";
    projectId = args.project || "demo-stmary";
  }

  const backup = JSON.parse(readFileSync(args.file, "utf8"));
  const { writes, counts, warnings } = planImport(backup, { loggedBy: args.loggedBy });

  for (const w of warnings) console.warn(`warning: ${w}`);

  if (!args.dryRun) {
    const { initializeApp } = await import("firebase-admin/app");
    const { getFirestore } = await import("firebase-admin/firestore");
    const app = initializeApp({ projectId });
    const db = getFirestore(app);
    const target = args.production ? `project ${projectId} (PRODUCTION)` : `emulator ${process.env.FIRESTORE_EMULATOR_HOST}, project ${projectId}`;
    console.log(`Writing ${writes.length} documents to ${target}…`);
    await applyImport(db, writes);
  }

  console.log(args.dryRun ? "Dry run: nothing written. Would import:" : "Imported:");
  console.log(`  families            ${counts.households} (${counts.people} people)`);
  console.log(`  visits              ${counts.visits}${counts.visitsSkipped ? ` (${counts.visitsSkipped} skipped)` : ""}`);
  console.log(`  engagement levels   ${counts.peopleWithLevels} people in ${counts.levelsDocs} families`);
  console.log(`  directoryTasks      ${counts.directoryTasks}`);
  console.log(`  directorySublists   ${counts.directorySublists}`);
  console.log(`  directoryIntake     ${counts.directoryIntake}`);
  console.log(`  directoryOutsiders  ${counts.directoryOutsiders}`);
  console.log(`  directoryHealth     ${counts.directoryHealth}`);
  console.log(`  jotform             ${counts.jotformDropped ? "dropped" : "none in the file"}`);
  console.log(`  warnings            ${warnings.length}`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((e) => { console.error(e.message || e); process.exit(1); });
}
