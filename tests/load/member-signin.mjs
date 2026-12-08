#!/usr/bin/env node
// Load test for the busiest moment we expect: member sign-in being announced
// and many parishioners signing in at once, while others browse the site.
//
// Runs against a local production build talking to the Firebase emulators,
// with a made-up directory the size of the real one. Never touches real data.
//
//   1. npx firebase emulators:start --only auth,firestore --project demo-stmary-load
//   2. npm run build && FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 \
//        FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099 \
//        NEXT_PUBLIC_MEMBER_PROJECT_ID=demo-stmary-load npx next start -p 3999
//   3. node tests/load/member-signin.mjs [--users 300] [--concurrency 25] [--families 377]
//
// Prints latency percentiles and error counts for: sign-in (POST
// /api/member/session), the family page data (GET /api/member/family), and
// public pages.

import { initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? Number(process.argv[i + 1]) : fallback;
};
const USERS = arg("users", 300);
const CONCURRENCY = arg("concurrency", 25);
const FAMILIES = arg("families", 377);
const BASE = process.env.LOAD_BASE ?? "http://localhost:3999";
const PROJECT = "demo-stmary-load";

process.env.FIRESTORE_EMULATOR_HOST ||= "127.0.0.1:8080";
process.env.FIREBASE_AUTH_EMULATOR_HOST ||= "127.0.0.1:9099";
initializeApp({ projectId: PROJECT });
const db = getFirestore();
const auth = getAuth();

const FIRST = ["Mina", "Mary", "George", "Sarah", "Peter", "Marina", "Kirollos", "Demiana", "Mark", "Irene", "Andrew", "Verena"];
const LAST = ["Testa", "Sampla", "Examply", "Demoson", "Fakey", "Mocker", "Stubbs", "Placeholt"];

// A directory shaped like the real one: ~3 people a family, adults with an
// email about 60% of the time.
async function seed() {
  const writer = db.bulkWriter();
  const emails = [];
  for (let f = 0; f < FAMILIES; f++) {
    const last = `${LAST[f % LAST.length]}${f}`;
    const people = [];
    const size = 1 + (f % 5);
    for (let p = 0; p < size; p++) {
      const adult = p < 2;
      const email = adult && (f + p) % 5 < 3 ? `${FIRST[(f + p) % FIRST.length].toLowerCase()}.${last.toLowerCase()}@example.com` : undefined;
      if (email) emails.push(email);
      people.push({
        id: `p${f}_${p}`,
        first: FIRST[(f * 3 + p) % FIRST.length],
        last,
        relation: p === 0 ? "head" : p === 1 ? "spouse" : "son",
        dob: adult ? `19${70 + (f % 20)}-0${1 + (p % 9)}-1${p % 9}` : `20${10 + (f % 9)}-0${1 + (p % 9)}-1${p % 9}`,
        status: "active",
        ...(email ? { email } : {}),
      });
    }
    writer.set(db.doc(`households/h${f}`), { street: `${f} Example Ave`, city: "Testville", state: "IL", zip: "60000", people, familyName: last });
  }
  await writer.close();
  return emails;
}

// Accounts: two thirds sign in with an email that's in the directory, the
// rest with one that isn't (they go to onboarding and get a name check).
async function makeUsers(emails) {
  const users = [];
  for (let i = 0; i < USERS; i++) {
    const known = i % 3 !== 2 && i < emails.length;
    const email = known ? emails[i] : `stranger${i}@example.com`;
    users.push({ uid: `u${i}`, email, password: "load-test-pass" });
  }
  for (let i = 0; i < users.length; i += 100) {
    await auth.importUsers(users.slice(i, i + 100).map((u) => ({ uid: u.uid, email: u.email, emailVerified: true, displayName: "Load Test" })));
  }
  for (const u of users) await auth.updateUser(u.uid, { password: u.password });
  return users;
}

async function idToken(u) {
  const res = await fetch(`http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=load`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: u.email, password: u.password, returnSecureToken: true }),
  });
  const j = await res.json();
  if (!j.idToken) throw new Error(`no token for ${u.email}: ${JSON.stringify(j).slice(0, 200)}`);
  return j.idToken;
}

/** Runs `jobs` with at most CONCURRENCY at once; returns {ms, ok, status} per job. */
async function run(jobs) {
  const results = [];
  let next = 0;
  async function worker() {
    while (next < jobs.length) {
      const job = jobs[next++];
      const t = performance.now();
      try {
        const status = await job();
        results.push({ ms: performance.now() - t, status });
      } catch (e) {
        results.push({ ms: performance.now() - t, status: String(e.message).slice(0, 40) });
      }
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  return results;
}

function report(name, results, wallMs) {
  const ms = results.map((r) => r.ms).sort((a, b) => a - b);
  const pct = (p) => Math.round(ms[Math.min(ms.length - 1, Math.floor((p / 100) * ms.length))]);
  const statuses = {};
  for (const r of results) statuses[r.status] = (statuses[r.status] ?? 0) + 1;
  console.log(
    `${name.padEnd(22)} n=${String(results.length).padEnd(4)} p50=${pct(50)}ms p95=${pct(95)}ms max=${Math.round(ms.at(-1))}ms ` +
      `rate=${(results.length / (wallMs / 1000)).toFixed(1)}/s  ${JSON.stringify(statuses)}`,
  );
}

const headers = { "Content-Type": "application/json", Origin: BASE };

console.log(`Seeding ${FAMILIES} families and ${USERS} accounts…`);
const emails = await seed();
const users = await makeUsers(emails);
const tokens = await Promise.all(users.map(idToken));
console.log(`Load: ${USERS} sign-ins, ${CONCURRENCY} at a time, against ${BASE}\n`);

let t0 = performance.now();
const cookies = new Array(users.length);
const signIn = await run(users.map((u, i) => async () => {
  const res = await fetch(`${BASE}/api/member/session`, { method: "POST", headers, body: JSON.stringify({ idToken: tokens[i] }) });
  cookies[i] = (res.headers.get("set-cookie") ?? "").match(/__session=[^;]+/)?.[0];
  await res.text();
  return res.status;
}));
report("sign-in", signIn, performance.now() - t0);

t0 = performance.now();
const family = await run(users.filter((_, i) => cookies[i]).map((_, k) => async () => {
  const cookie = cookies.filter(Boolean)[k];
  const res = await fetch(`${BASE}/api/member/family`, { headers: { Cookie: cookie } });
  await res.text();
  return res.status;
}));
report("family data", family, performance.now() - t0);

const pages = ["/", "/sermons", "/articles", "/events", "/contact", "/donate"];
t0 = performance.now();
const pub = await run(Array.from({ length: USERS }, (_, i) => async () => {
  const res = await fetch(`${BASE}${pages[i % pages.length]}`);
  await res.text();
  return res.status;
}));
report("public pages", pub, performance.now() - t0);

const linked = (await db.collection("memberLinks").count().get()).data().count;
const events = (await db.collection("memberEvents").count().get()).data().count;
console.log(`\nLinked accounts: ${linked}, link notices: ${events} (each linked account should have exactly one notice).`);
process.exit(0);
