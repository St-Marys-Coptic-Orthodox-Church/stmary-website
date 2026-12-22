/**
 * Finding a typed place (a street address, a city or a ZIP code) without an
 * online geocoder, so nothing typed and no parish data leaves the browser.
 *
 * - A 5-digit ZIP code in the text is placed at that ZIP code's center (zipc.ts).
 * - A known suburb is placed at the middle of its ZIP codes.
 * - Any other city or town is placed at the middle of the listed families who
 *   live there, from their saved map positions. Unlisted families are never
 *   used for this, so their location can't be worked out from it.
 */
import type { Household } from "./types";
import { placeOf, zipCenter } from "./geo";

export type Point = { lat: number; lng: number };
export type PlaceKind = "zip" | "city" | "families";
export type PlaceHit = Point & { kind: PlaceKind; label: string };

/** Suburbs and their ZIP codes (public ZIP code data). */
const TOWN_ZIPS: Record<string, string[]> = {
    "algonquin": ["60102"],
    "antioch": ["60002"],
    "arlington heights": ["60004", "60005"],
    "barrington": ["60010"],
    "bartlett": ["60103"],
    "bloomingdale": ["60108"],
    "buffalo grove": ["60089"],
    "carol stream": ["60188"],
    "carpentersville": ["60110"],
    "cary": ["60013"],
    "chicago": ["60601", "60610", "60614", "60618", "60625", "60630", "60631", "60634", "60640", "60641", "60646", "60656", "60659"],
    "crystal lake": ["60012", "60014"],
    "des plaines": ["60016", "60018"],
    "downers grove": ["60515", "60516"],
    "elgin": ["60120", "60123", "60124"],
    "elk grove village": ["60007"],
    "evanston": ["60201", "60202"],
    "fox river grove": ["60021"],
    "gilberts": ["60136"],
    "glenview": ["60025", "60026"],
    "grayslake": ["60030"],
    "gurnee": ["60031"],
    "hanover park": ["60133"],
    "hoffman estates": ["60169", "60192"],
    "huntley": ["60142"],
    "itasca": ["60143"],
    "kildeer": ["60047"],
    "lake zurich": ["60047"],
    "lake in the hills": ["60156"],
    "libertyville": ["60048"],
    "lincolnshire": ["60069"],
    "lombard": ["60148"],
    "long grove": ["60047"],
    "mchenry": ["60050", "60051"],
    "mount prospect": ["60056"],
    "mt prospect": ["60056"],
    "mundelein": ["60060"],
    "naperville": ["60540", "60563", "60564", "60565"],
    "niles": ["60714"],
    "norridge": ["60706"],
    "northbrook": ["60062"],
    "palatine": ["60067", "60074"],
    "park ridge": ["60068"],
    "prospect heights": ["60070"],
    "rolling meadows": ["60008"],
    "roselle": ["60172"],
    "round lake": ["60073"],
    "schaumburg": ["60173", "60193", "60194", "60195"],
    "skokie": ["60076", "60077"],
    "south barrington": ["60010"],
    "streamwood": ["60107"],
    "vernon hills": ["60061"],
    "wheeling": ["60090"],
    "woodstock": ["60098"]
};

/** Lower case, no accents or punctuation, single spaces. */
export const cleanPlace = (s: unknown) => String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

const middle = (pts: Point[]): Point | null => pts.length
    ? { lat: pts.reduce((s, p) => s + p.lat, 0) / pts.length, lng: pts.reduce((s, p) => s + p.lng, 0) / pts.length }
    : null;

const zipPoints = (zips: string[]): Point[] =>
    zips.map(zipCenter).filter((z): z is [number, number] => !!z).map(([lat, lng]) => ({ lat, lng }));

/** The 5-digit ZIP code in the text, if there is one. */
export function zipIn(text: string): string | null {
    const m = String(text ?? "").match(/\b(\d{5})(?:-\d{4})?\b/);
    return m ? m[1] : null;
}

/** The longest known town whose name appears in the text as whole words, or null. */
export function townIn(text: string): string | null {
    const words = " " + cleanPlace(text) + " ";
    let best: string | null = null;
    for (const town of Object.keys(TOWN_ZIPS))
        if (words.includes(" " + town + " ") && (!best || town.length > best.length)) best = town;
    return best;
}

const titleCase = (s: string) => s.replace(/\b\w/g, c => c.toUpperCase());

/** Words in an address that are never a town name. */
const NOT_TOWN = new Set(["il", "illinois", "in", "indiana", "wi", "wisconsin", "usa", "us", "united", "states",
    "st", "street", "ave", "avenue", "rd", "road", "dr", "drive", "ln", "lane", "ct", "court", "blvd", "boulevard",
    "pl", "place", "way", "cir", "circle", "trl", "trail", "pkwy", "parkway", "ter", "terrace", "hwy", "highway",
    "n", "s", "e", "w", "north", "south", "east", "west", "apt", "unit", "ste", "suite"]);

const townWords = (p: string) => p.replace(/\b\d{5}( \d{4})?\b/g, " ").split(" ")
    .filter(w => w && !/^\d+$/.test(w) && !NOT_TOWN.has(w)).join(" ").trim();

/**
 * Guesses the town in a typed address: the part after the last comma that isn't
 * a state or ZIP; otherwise the words left after dropping the street number,
 * street words and the ZIP.
 */
export function townGuess(text: string): string {
    const raw = String(text ?? "");
    if (raw.includes(",")) {
        const parts = raw.split(",");
        for (let i = parts.length - 1; i >= 1; i--) {
            const p = townWords(cleanPlace(parts[i]));
            if (p) return p;
        }
    }
    return townWords(cleanPlace(raw));
}

/**
 * Where a typed place is, or null when it can't be found. `families` are the
 * directory's households; only listed ones with a known city are used.
 */
export function findPlace(text: string, families: Household[]): PlaceHit | null {
    const typed = String(text ?? "").trim();
    if (!typed) return null;

    const zip = zipIn(typed);
    if (zip) {
        const z = zipCenter(zip);
        if (z) return { lat: z[0], lng: z[1], kind: "zip", label: "ZIP code " + zip };
        // An unknown ZIP: fall back to a town named in the text, if there is one.
    }

    const town = townIn(typed);
    if (town) {
        const c = middle(zipPoints(TOWN_ZIPS[town]));
        if (c) return { ...c, kind: "city", label: titleCase(town === "mt prospect" ? "mount prospect" : town) };
    }

    const guess = townGuess(typed);
    if (!guess) return null;
    const pts: Point[] = [];
    for (const h of families) {
        if (h.unlisted || cleanPlace(h.city) !== guess) continue;
        const at = placeOf(h);
        if (at) pts.push({ lat: at.lat, lng: at.lng });
    }
    const c = middle(pts);
    return c ? { ...c, kind: "families", label: titleCase(guess) } : null;
}

/** The address the map shows for a family: "Address withheld" for an unlisted family. */
export const mapAddress = (h: Household, none = ""): string =>
    h.unlisted ? "Address withheld" : ([h.street, [h.city, h.state].filter(Boolean).join(", "), h.zip]
        .filter(Boolean).join(" ").replace(/\s+/g, " ") || none);
