import { unstable_cache } from "next/cache";
import { getApp, getApps, initializeApp } from "firebase/app";
import { collection, doc, getDoc, getDocs, getFirestore, Timestamp } from "firebase/firestore/lite";

// Public Firebase web config (not secret). Content is publicly readable;
// Firestore security rules allow writes only from CMS admins.
const firebaseConfig = {
  apiKey: "AIzaSyD5YjXdKk4x99hW36gP-lfE3may8xkvdyA",
  authDomain: "stmary-website.firebaseapp.com",
  projectId: "stmary-website",
  storageBucket: "stmary-website.firebasestorage.app",
  messagingSenderId: "705443336625",
  appId: "1:705443336625:web:2c1eb33fa86eae792cad90",
};

function db() {
  const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
  return getFirestore(app);
}

// Firestore timestamps become ISO strings so pages can pass them to `new Date()`
// and to client components.
function plain(value: unknown): unknown {
  if (value instanceof Timestamp) return value.toDate().toISOString();
  if (Array.isArray(value)) return value.map(plain);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, plain(v)]));
  }
  return value;
}

type WithId<T> = T & { id: string };

// Content is cached for up to a day. When an admin saves or deletes something,
// the CMS calls /api/revalidate, which clears that collection's tag so the
// change shows immediately. The daily refresh is only a safety net.
export const CACHE_SECONDS = 86400;

export const COLLECTIONS = [
  "pages",
  "announcements",
  "events",
  "sermons",
  "articles",
  "staff",
  "gallery",
  "settings",
  "services",
  "theme",
  "siteText",
] as const;

export function collectionTag(name: string) {
  return `firestore:${name}`;
}

// Long fields listed in `omit` are dropped before caching: Next.js won't cache
// an entry over 2 MB, and list pages only need summaries.
async function readCollection(name: string, omit: string[] = []): Promise<WithId<Record<string, unknown>>[]> {
  const snapshot = await getDocs(collection(db(), name));
  return snapshot.docs.map((d) => {
    const data = plain(d.data()) as Record<string, unknown>;
    for (const key of omit) delete data[key];
    return { id: d.id, ...data };
  });
}

// One cached reader per collection, so each can carry its own tag.
const collectionReaders = new Map<string, () => Promise<WithId<Record<string, unknown>>[]>>();

function getAll<T>(name: string, omit: string[] = []): Promise<WithId<T>[]> {
  const key = `${name}|${omit.join(",")}`;
  let reader = collectionReaders.get(key);
  if (!reader) {
    reader = unstable_cache(() => readCollection(name, omit), ["firestore-collection", key], {
      tags: [collectionTag(name)],
      revalidate: CACHE_SECONDS,
    });
    collectionReaders.set(key, reader);
  }
  return reader() as Promise<WithId<T>[]>;
}

const documentReaders = new Map<string, (id: string) => Promise<Record<string, unknown> | null>>();

// Uncached read, for previewing drafts (they must show the latest save).
export async function getOneFresh<T>(name: string, id: string): Promise<T | null> {
  const snapshot = await getDoc(doc(db(), name, id));
  return snapshot.exists() ? (plain(snapshot.data()) as T) : null;
}

export function getOne<T>(name: string, id: string): Promise<T | null> {
  let reader = documentReaders.get(name);
  if (!reader) {
    reader = unstable_cache(
      async (docId: string) => {
        const snapshot = await getDoc(doc(db(), name, docId));
        return snapshot.exists() ? (plain(snapshot.data()) as Record<string, unknown>) : null;
      },
      ["firestore-document", name],
      { tags: [collectionTag(name)], revalidate: CACHE_SECONDS },
    );
    documentReaders.set(name, reader);
  }
  return reader(id) as Promise<T | null>;
}

// Sorting happens here rather than in Firestore, because Firestore's orderBy
// drops documents that are missing the field. The collections are small.
function byDate<T>(items: T[], key: keyof T, direction: "asc" | "desc") {
  const time = (item: T) => (item[key] ? new Date(String(item[key])).getTime() : 0);
  return [...items].sort((a, b) => (direction === "asc" ? time(a) - time(b) : time(b) - time(a)));
}

type Language = "English" | "Arabic" | null;

export type Sermon = {
  title: string;
  date: string;
  speaker?: string | null;
  language?: Language;
  audioUrl?: string | null;
  videoUrl?: string | null;
  thumbnail?: string | null;
  body?: string | null;
};

export type Article = {
  title: string;
  date: string;
  author?: string | null;
  language?: Language;
  coverImage?: string | null;
  excerpt?: string | null;
  body?: string | null;
  pdfUrl?: string | null;
};

export type Event = {
  title: string;
  startDate: string;
  endDate?: string | null;
  location?: string | null;
  isRecurring?: boolean | null;
  recurringPattern?: string | null;
  image?: string | null;
  body?: string | null;
};

export type StaffMember = {
  name: string;
  title: string;
  type?: "Clergy" | "Deacon" | "Staff" | "Community" | null;
  photo?: string | null;
  email?: string | null;
  phone?: string | null;
  body?: string | null;
  order?: number | null;
};

export type GalleryAlbum = {
  title: string;
  date?: string | null;
  coverImage?: string | null;
  description?: string | null;
  photos?: { src?: string | null; caption?: string | null }[] | null;
};

export async function getSermons() {
  return byDate(await getAll<Sermon>("sermons"), "date", "desc");
}

// Summaries only (no body). The full text comes from getArticle.
export async function getArticles() {
  return byDate(await getAll<Article>("articles", ["body"]), "date", "desc");
}

export async function getEvents() {
  return byDate(await getAll<Event>("events"), "startDate", "asc");
}

export async function getStaff() {
  const staff = await getAll<StaffMember>("staff");
  return staff.sort((a, b) => (a.order ?? Infinity) - (b.order ?? Infinity));
}

export async function getGalleryAlbums() {
  return byDate(await getAll<GalleryAlbum>("gallery"), "date", "desc");
}

export async function getArticle(id: string) {
  return getOne<Article>("articles", id);
}

export type Page = { title: string; description?: string | null; body?: string | null };

export async function getPage(id: string) {
  return getOne<Page>("pages", id);
}

export type Service = {
  name: string;
  day: string;
  startTime: string;
  endTime?: string | null;
  order?: number | null;
};

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export async function getServices() {
  const services = await getAll<Service>("services");
  return services.sort(
    (a, b) => DAYS.indexOf(a.day) - DAYS.indexOf(b.day) || (a.order ?? 0) - (b.order ?? 0),
  );
}

// Upcoming: events that haven't ended yet plus recurring ones, soonest first.
// Past: everything else, most recent first.
export async function getEventsByTime() {
  const now = Date.now();
  const events = await getEvents();
  const isUpcoming = (e: WithId<Event>) => e.isRecurring || new Date(e.endDate ?? e.startDate).getTime() >= now;
  return { upcoming: events.filter(isUpcoming), past: events.filter((e) => !isUpcoming(e)).reverse() };
}

export async function getUpcomingEvents(limit: number) {
  return (await getEventsByTime()).upcoming.slice(0, limit);
}

export function isArabic(text?: string | null) {
  return /[\u0600-\u06FF]/.test(text ?? "");
}

export const PAGE_SIZE = 24;

export function paginate<T>(items: T[], page: number) {
  const pages = Math.max(1, Math.ceil(items.length / PAGE_SIZE));
  const current = Math.min(Math.max(1, page), pages);
  return {
    items: items.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE),
    page: current,
    pages,
    total: items.length,
  };
}
