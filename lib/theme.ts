import { draftMode } from "next/headers";
import { getOne, getOneFresh } from "@/lib/content";

// Site look, edited in the CMS under "Theme". Every option is curated, and
// anything missing or unexpected falls back to the default.

export const DEFAULT_ACCENT = "#7b2d2d";

const SURFACES = ["warm", "white", "stone"] as const;
const HEADING_FONTS = ["newsreader", "lora", "garamond", "plex"] as const;
const BODY_FONTS = ["plex", "source-sans", "noto-sans"] as const;
const TEXT_SIZES = ["normal", "large"] as const;

// Page backgrounds per surface, used to keep the accent readable as link text.
const SURFACE_PAPER: Record<(typeof SURFACES)[number], string> = {
  warm: "#f7f4ee",
  white: "#ffffff",
  stone: "#f3f4f6",
};

export type Theme = {
  accent: string;
  accentHover: string;
  surface: (typeof SURFACES)[number];
  headingFont: (typeof HEADING_FONTS)[number];
  bodyFont: (typeof BODY_FONTS)[number];
  textSize: (typeof TEXT_SIZES)[number];
  // Browser tab icon: an uploaded image, or the Coptic cross in the accent color.
  tabIcon: string;
};

type StoredTheme = Partial<
  Record<"accentColor" | "surface" | "headingFont" | "bodyFont" | "textSize" | "tabIcon", string | null>
>;

// The header's Coptic cross (components/CopticCross.tsx) as an SVG data URL.
function crossIcon(color: string) {
  const bars = [
    [10, 3, 4, 18], [3, 10, 18, 4], [7, 2, 10, 2.5], [7, 19.5, 10, 2.5], [2, 7, 2.5, 10], [19.5, 7, 2.5, 10],
  ]
    .map(([x, y, w, h]) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="0.5"/>`)
    .join("");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="${color}">${bars}</svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

function pick<T extends readonly string[]>(options: T, value: string | null | undefined, fallback: T[number]): T[number] {
  return options.includes(value ?? "") ? (value as T[number]) : fallback;
}

function rgb(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function toHex([r, g, b]: number[]) {
  return `#${[r, g, b].map((c) => Math.round(c).toString(16).padStart(2, "0")).join("")}`;
}

function luminance(hex: string) {
  const [r, g, b] = rgb(hex).map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a: string, b: string) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

function darken(hex: string, amount: number) {
  return toHex(rgb(hex).map((c) => c * (1 - amount)));
}

// The accent sits under white button text and is used as link text on the
// page background, so darken it until both reach 4.5:1 (WCAG AA).
function readableAccent(hex: string, paper: string) {
  let color = hex;
  for (let i = 0; i < 40 && Math.min(contrast(color, "#ffffff"), contrast(color, paper)) < 4.5; i++) {
    color = darken(color, 0.05);
  }
  return color;
}

export async function isPreview() {
  try {
    return (await draftMode()).isEnabled;
  } catch {
    return false;
  }
}

// Reads a settings document, falling back to {} on any error so a missing
// document or a rules problem can never break the site. In preview, the
// "draft" document is read fresh; otherwise the cached live "site" document.
async function readSettings<T>(collection: string): Promise<Partial<T>> {
  try {
    if (await isPreview()) {
      const draft = await getOneFresh<Partial<T>>(collection, "draft");
      if (draft) return draft;
    }
    return (await getOne<Partial<T>>(collection, "site")) ?? {};
  } catch (e) {
    console.error(`Could not read ${collection}/site, using defaults`, e);
    return {};
  }
}

export async function getTheme(): Promise<Theme> {
  const stored = await readSettings<StoredTheme>("theme");
  const surface = pick(SURFACES, stored.surface, "warm");
  const raw = /^#[0-9a-fA-F]{6}$/.test(stored.accentColor ?? "") ? stored.accentColor!.toLowerCase() : DEFAULT_ACCENT;
  const accent = readableAccent(raw, SURFACE_PAPER[surface]);
  return {
    accent,
    accentHover: darken(accent, 0.15),
    surface,
    headingFont: pick(HEADING_FONTS, stored.headingFont, "newsreader"),
    bodyFont: pick(BODY_FONTS, stored.bodyFont, "plex"),
    textSize: pick(TEXT_SIZES, stored.textSize, "normal"),
    tabIcon: stored.tabIcon?.startsWith("https://") ? stored.tabIcon : crossIcon(accent),
  };
}

// Editable wording, edited in the CMS under "Site Text". Blank means default.
export const DEFAULT_TEXT = {
  heroLocation: "Palatine, Illinois",
  heroTitle: "St. Mary's Coptic Orthodox Church",
  heroIntro: "", // blank: built from the Sunday service time and the address
  heroImage: "", // blank: the icon of St. Mary
  visitTitle: "New to St. Mary's?",
  visitText: "Here is what to expect at a Coptic Orthodox liturgy, how to prepare for communion, and how to find us.",
  historyText:
    "St. Mary's Coptic Orthodox Church of Chicago was built and founded by Fr. Isaac Tanios. Today the parish is served by Fr. Yohanna Meshreki and Fr. David Hanna.",
  sermonsSubtitle: "Recordings from our clergy, in English and Arabic",
  articlesSubtitle: "Reflections and teaching from our clergy",
  eventsSubtitle: "Gatherings, feasts and activities at St. Mary's",
  gallerySubtitle: "Photos from services and community events",
  clergySubtitle: "Our priests, and the founder of St. Mary's",
  aboutSubtitle: "St. Mary's Coptic Orthodox Church in Palatine, Illinois",
  contactSubtitle: "How to reach and find St. Mary's",
  donateSubtitle: "Support the ministries and services of St. Mary's",
};

export type SiteText = typeof DEFAULT_TEXT;

export async function getSiteText(): Promise<SiteText> {
  const stored = await readSettings<Record<keyof SiteText, string | null>>("siteText");
  const text = { ...DEFAULT_TEXT };
  for (const key of Object.keys(DEFAULT_TEXT) as (keyof SiteText)[]) {
    const value = stored[key];
    if (typeof value === "string" && value.trim()) text[key] = value.trim();
  }
  return text;
}
