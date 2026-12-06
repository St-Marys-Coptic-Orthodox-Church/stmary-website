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

async function getAll<T>(name: string): Promise<WithId<T>[]> {
  const snapshot = await getDocs(collection(db(), name));
  return snapshot.docs.map((d) => ({ id: d.id, ...(plain(d.data()) as T) }));
}

export async function getOne<T>(name: string, id: string): Promise<T | null> {
  const snapshot = await getDoc(doc(db(), name, id));
  return snapshot.exists() ? (plain(snapshot.data()) as T) : null;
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

export async function getArticles() {
  return byDate(await getAll<Article>("articles"), "date", "desc");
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
