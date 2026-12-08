#!/usr/bin/env node
// Copies the old website's photo gallery and its one-off calendar events into
// this project, like the earlier sermon and article archive import.
//
//   node scripts/archive/import-gallery-events.mjs --dry-run
//   node scripts/archive/import-gallery-events.mjs --production --project stmary-website
//
// Without --production it writes to the emulators (demo-stmary). --dry-run
// crawls and prints what it would write, and writes nothing.
//
// Gallery: every album on www.stmaryofchicago.org/Gallery, with all its pages
// of photos. Each photo is copied from the old site's Azure storage into
// Firebase Storage at archive/gallery/<album>-<file>, which storage.rules makes
// public, and the album is written to gallery/old-album-<id>. Repeat shots
// listed in DUPLICATES are left out.
//
// Events: only the calendar's "Event" entries (special events). The calendar
// also holds about 2,300 dated copies of the weekly services (liturgies,
// vespers, Bible study). Those are left out: the Services page already lists
// the weekly schedule, and /events would drown in them. Written to
// events/old-event-<id>. Stable IDs make the script safe to run again.

import { getApps, initializeApp, applicationDefault } from "firebase-admin/app";
import { getFirestore, Timestamp } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import { fileURLToPath } from "node:url";

const OLD = "https://www.stmaryofchicago.org";
const TIME_ZONE = "America/Chicago";
// The old calendar's service groups, from the checkboxes on /Calendar.
const SERVICE_IDS = [16, 17, 18, 19, 20, 33, 21, 22, 23, 24, 25, 31, 32, 35, 36, 39, 26];
const EVENT_SERVICE = 26; // "Event": one-off parish events
// Repeat shots of the same moment on the old site, picked by eye; the clearest of each burst is kept.
export const DUPLICATES = new Set([
  "11-dsc_0075.jpg", "11-dsc_0197.jpg", "11-dsc_0199.jpg", "11-dsc_0204.jpg", "11-dsc_0211.jpg", "11-dsc_0213.jpg",
  "11-dsc_0222.jpg", "11-dsc_0226.jpg", "11-dsc_0230.jpg", "11-dsc_0233.jpg", "11-dsc_0237.jpg", "11-dsc_0288.jpg",
  "11-dsc_0308.jpg", "11-dsc_0319.jpg", "11-dsc_0345.jpg", "11-dsc_0354.jpg", "11-dsc_0398.jpg",
  "16-dsc_0090.jpg", "16-dsc_0091.jpg", "16-dsc_0093.jpg", "16-dsc_0094.jpg", "19-dsc_0054.jpg",
]);

// A Chicago wall-clock time ("2019-10-05T09:00:00", no offset) as a Date.
export function chicagoTime(wall) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(wall ?? "");
  if (!m) return null;
  const [y, mo, d, h, mi, s = "0"] = m.slice(1).map(Number);
  if (y < 1900) return null; // the old data has a "0020-04-18" typo
  const asUtc = Date.UTC(y, mo - 1, d, h, mi, s);
  // Chicago's offset at that moment, read back from Intl (handles daylight saving).
  const offsetAt = (t) => {
    const p = Object.fromEntries(
      new Intl.DateTimeFormat("en-US", { timeZone: TIME_ZONE, hourCycle: "h23", year: "numeric", month: "2-digit",
        day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })
        .formatToParts(new Date(t)).map((x) => [x.type, x.value]),
    );
    return Date.UTC(+p.year, p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - t;
  };
  const guess = asUtc - offsetAt(asUtc);
  return new Date(asUtc - offsetAt(guess));
}

const clean = (s) => (s ?? "").replace(/\s+/g, " ").trim();

// One old calendar entry as an events document (fields isValidEvent allows).
export function toEvent(entry) {
  const english = clean(entry.notes);
  const arabic = clean(entry.notesArabic);
  const start = chicagoTime(entry.from);
  if (!start) return null;
  const end = chicagoTime(entry.to);
  /** @type {{ title: string, startDate: Date, endDate?: Date, body?: string }} */
  const doc = { title: (english || arabic || "Parish event").slice(0, 200), startDate: start };
  if (end && end > start) doc.endDate = end;
  if (arabic && arabic.toLowerCase() !== doc.title.toLowerCase()) doc.body = arabic.slice(0, 10000);
  return doc;
}

const decode = (s) =>
  s.replace(/<[^>]+>/g, "").replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d)).replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&").trim();

async function get(url, as = "text") {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return as === "bytes" ? Buffer.from(await res.arrayBuffer()) : res.text();
}

async function crawlGallery() {
  const index = await get(`${OLD}/Gallery`);
  const found = [...index.matchAll(
    /href="\/Gallery\/Details\/(\d+)">\s*<div class="gallery__info"[^>]*>\s*<h3>\s*(.*?)\s*<\/h3>\s*<h5>\s*(\d+) Items/gs,
  )];
  const albums = [];
  for (const [, id, date, count] of found) {
    const photos = [];
    let title = "";
    for (let page = 1; ; page++) {
      const html = await get(`${OLD}/Gallery/Details/${id}?page=${page}`);
      // The album's own heading is the second one on the page, after "Gallery".
      title ||= decode([...html.matchAll(/<h[1-3][^>]*>(.*?)<\/h[1-3]>/gs)][1]?.[1] ?? "");
      const re = new RegExp(`"(https://stmarychicago\\.blob\\.core\\.windows\\.net/photoalbums-${id}/[^"]+)"`, "g");
      const fresh = [...new Set([...html.matchAll(re)].map((m) => m[1]))].filter((u) => !photos.includes(u));
      if (fresh.length === 0) break;
      photos.push(...fresh);
    }
    if (photos.length !== +count) throw new Error(`Album ${id}: found ${photos.length} photos, the site says ${count}`);
    albums.push({ id, title: title || `Album ${id}`, date: new Date(`${date} 12:00 UTC`), photos });
  }
  return albums;
}

async function crawlEvents() {
  const q = SERVICE_IDS.map((s) => `serviceIds=${s}`).join("&");
  const all = JSON.parse(await get(`${OLD}/Calendar/GetSchedules?start=2000-01-01&end=2030-01-01&${q}`));
  return { total: all.length, events: all.filter((e) => e.serviceId === EVENT_SERVICE) };
}

async function main() {
  const args = process.argv.slice(2);
  const flag = (name) => args.includes(name);
  const value = (name) => args[args.indexOf(name) + 1];
  const dryRun = flag("--dry-run");
  const production = flag("--production");
  if (production && !flag("--project")) throw new Error("--production needs --project <id>");
  const projectId = production ? value("--project") : "demo-stmary";
  if (!production) {
    process.env.FIRESTORE_EMULATOR_HOST ||= "127.0.0.1:8080";
    process.env.FIREBASE_STORAGE_EMULATOR_HOST ||= "127.0.0.1:9199";
  }

  const albums = await crawlGallery();
  const { total, events } = await crawlEvents();
  const eventDocs = events.map((e) => [`old-event-${e.id}`, toEvent(e)]).filter(([, d]) => d);
  console.log(`Gallery: ${albums.length} albums, ${albums.reduce((n, a) => n + a.photos.length, 0)} photos`);
  for (const a of albums) console.log(`  ${a.id} ${a.title} (${a.date.toISOString().slice(0, 10)}): ${a.photos.length}`);
  console.log(`Calendar: ${total} entries; importing ${eventDocs.length} special events, skipping ${total - events.length} service times`);
  if (dryRun) {
    for (const [id, d] of eventDocs.slice(-5)) console.log(`  ${id}`, d);
    return;
  }

  if (!getApps().length) {
    initializeApp({
      projectId,
      storageBucket: production ? `${projectId}.firebasestorage.app` : `${projectId}.appspot.com`,
      ...(production ? { credential: applicationDefault() } : {}),
    });
  }
  const db = getFirestore();
  const bucket = getStorage().bucket();
  const base = production
    ? `https://firebasestorage.googleapis.com/v0/b/${bucket.name}/o/`
    : `http://${process.env.FIREBASE_STORAGE_EMULATOR_HOST}/v0/b/${bucket.name}/o/`;

  for (const album of albums) {
    const photos = [];
    for (const url of album.photos) {
      const name = `${album.id}-${decodeURIComponent(url.split("/").pop())}`;
      if (DUPLICATES.has(name)) continue;
      const path = `archive/gallery/${name}`;
      const file = bucket.file(path);
      if (!(await file.exists())[0]) {
        const bytes = await get(url, "bytes");
        await file.save(bytes, { contentType: "image/jpeg", metadata: { cacheControl: "public, max-age=31536000" } });
      }
      // Pages show the 1600px copy in archive/gallery-web/ when there is one (made with
      // vips, EXIF stripped): App Hosting serves next/image unresized.
      const web = `archive/gallery-web/${name}`;
      const shown = (await bucket.file(web).exists())[0] ? web : path;
      photos.push({ src: `${base}${encodeURIComponent(shown)}?alt=media` });
    }
    await db.doc(`gallery/old-album-${album.id}`).set({
      title: album.title,
      date: Timestamp.fromDate(album.date),
      coverImage: photos[0]?.src ?? null,
      photos,
    });
    console.log(`  wrote album ${album.id} (${photos.length} photos)`);
  }

  const writer = db.bulkWriter();
  for (const [id, d] of eventDocs) {
    writer.set(db.doc(`events/${id}`), {
      ...d,
      startDate: Timestamp.fromDate(d.startDate),
      ...(d.endDate ? { endDate: Timestamp.fromDate(d.endDate) } : {}),
    });
  }
  await writer.close();
  console.log(`  wrote ${eventDocs.length} events`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
}
