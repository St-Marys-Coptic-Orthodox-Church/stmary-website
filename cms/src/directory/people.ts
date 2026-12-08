/**
 * Small helpers about people and families, shared by the directory tools.
 * Ported from the old directory app so lists, labels and ages read the same.
 * Anything that depends on today's date takes `now`, so tests can fix it.
 */
import type { Household, Person } from "./types";

export const pad = (n: number | string) => String(n).padStart(2, "0");

/** A date as YYYY-MM-DD, in local time. */
export function isoDay(d: Date = new Date()): string {
    return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
}

/** "Mar 4, 2026" for a YYYY-MM-DD date (or an ISO time, of which the date is used). */
export function fmtDate(iso?: string | null): string {
    if (!iso) return "";
    const d = new Date(iso.slice(0, 10) + "T12:00:00");
    if (isNaN(d.getTime())) return iso;
    return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

/** Lowercase, with anything that isn't a letter or digit turned into single spaces. */
export const norm = (s: unknown) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** Living members who still belong to the parish. */
export const live = (p: Person) => p.status !== "reposed" && p.status !== "moved";

/** Everyone not reposed (moved-away members still count for a family). */
export const notReposed = (p: Person) => p.status !== "reposed";

export function fullName(p: Person): string {
    return (p.first || "") + (p.nickname ? " (" + p.nickname + ")" : "") + " " + (p.last || "");
}

/** Whole years old today, or null without a birth date. */
export function age(dob: string | undefined | null, now: Date = new Date()): number | null {
    if (!dob) return null;
    const d = new Date(dob + "T12:00:00");
    let a = now.getFullYear() - d.getFullYear();
    if (now.getMonth() < d.getMonth() || (now.getMonth() === d.getMonth() && now.getDate() < d.getDate())) a--;
    return a;
}

/** School grade (-1 Pre-K, 0 K, 1-12), from the override or the September 1 cutoff. */
export function gradeNum(p: Person, now: Date = new Date()): number | null {
    if (p.gradeOverride !== undefined && p.gradeOverride !== null && p.gradeOverride !== "") return Number(p.gradeOverride);
    if (!p.dob) return null;
    const sy = now.getMonth() >= 7 ? now.getFullYear() : now.getFullYear() - 1;
    const d = new Date(p.dob + "T12:00:00"), cut = new Date(sy, 8, 1);
    let a = cut.getFullYear() - d.getFullYear();
    if (cut.getMonth() < d.getMonth() || (cut.getMonth() === d.getMonth() && cut.getDate() < d.getDate())) a--;
    const g = a - 5;
    return g < -1 || g > 12 ? null : g;
}

export function gradeLabel(g: number | null | undefined): string {
    if (g === null || g === undefined || isNaN(g)) return "";
    if (g < 0) return "Pre-K";
    if (g === 0) return "K";
    const s = ["th", "st", "nd", "rd"];
    const v = g % 100;
    return g + (s[(v - 20) % 10] || s[v] || s[0]);
}

export const BANDS = ["Under 18", "18 to 29", "30 to 50", "51 to 60", "60+"] as const;
const BAND_RANGE: Record<string, [number, number]> = {
    "Under 18": [0, 17], "18 to 29": [18, 29], "30 to 50": [30, 50], "51 to 60": [51, 60], "60+": [61, 120]
};

export function ageBand(p: Person, now: Date = new Date()): string {
    const a = age(p.dob, now);
    if (a !== null) return a < 18 ? BANDS[0] : a < 30 ? BANDS[1] : a <= 50 ? BANDS[2] : a <= 60 ? BANDS[3] : BANDS[4];
    return p.ageGroup || "";
}

/** The youngest and oldest a person could be, from the birth date or the age group. */
export function ageRange(p: Person, now: Date = new Date()): [number, number] | null {
    const a = age(p.dob, now);
    if (a !== null) return [a, a];
    return BAND_RANGE[p.ageGroup || ""] || null;
}

/** A child, for printed lists: not head or spouse, and under 18 by birth date or age group. */
export function isKid(p: Person, now: Date = new Date()): boolean {
    if (p.relation === "head" || p.relation === "spouse") return false;
    const a = age(p.dob, now);
    if (a !== null) return a < 18;
    return p.ageGroup === "Under 18";
}

export const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August",
    "September", "October", "November", "December"];

/** Birthday month (0-11), day and year (null when only month and day are known). */
export function bdayMD(p: Person): { m: number; d: number; y: number | null } | null {
    if (p.dob) {
        const d = new Date(p.dob + "T12:00:00");
        return { m: d.getMonth(), d: d.getDate(), y: d.getFullYear() };
    }
    if (p.bmonth !== undefined && p.bmonth !== null && p.bmonth !== "" && p.bday) return { m: Number(p.bmonth), d: Number(p.bday), y: null };
    return null;
}

export function bdayText(p: Person): string {
    const b = bdayMD(p);
    return b ? new Date(2000, b.m, b.d).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "";
}

export const RELS: [string, string][] = [["head", "Head of household"], ["spouse", "Spouse"], ["son", "Son"],
    ["daughter", "Daughter"], ["father", "Father"], ["mother", "Mother"], ["brother", "Brother"], ["sister", "Sister"],
    ["grandfather", "Grandfather"], ["grandmother", "Grandmother"], ["grandson", "Grandson"],
    ["granddaughter", "Granddaughter"], ["other", "Other relative"], ["ward", "Guardian or ward"]];
const INLAW = new Set(["son", "daughter", "father", "mother", "brother", "sister"]);

export const relName = (v?: string) => (RELS.find(r => r[0] === v) || ["", "Other relative"])[1];

export function relLabel(p: Person): string {
    const b = relName(p.relation);
    return p.byMarriage && INLAW.has(p.relation || "") ? b + "-in-law" : b;
}

export const STATUSES: [string, string][] = [["active", "1st Church"], ["second", "2nd Church"], ["visitor", "Visitor"],
    ["moved", "Moved away"], ["reposed", "Reposed"]];
export const statName = (v?: string) => (STATUSES.find(r => r[0] === v) || ["", "1st Church"])[1];

export const PARISHES: [string, string][] = [["SMC", "SMC"], ["AMC", "AMC"], ["both", "SMC and AMC"]];
export const parishName = (k?: string) => (PARISHES.find(s => s[0] === k) || ["", ""])[1];

/** Whether a person goes to the given Sunday church ("unset" matches people with none). */
export function parishMatch(p: Person, v: string): boolean {
    return v === "unset" ? !p.parish : (p.parish === v || (p.parish === "both" && v !== "both"));
}

export function headOf(h: Pick<Household, "people">): Person {
    const ps = h.people || [];
    return ps.find(p => p.relation === "head" && live(p)) || ps.find(live) || ps[0] || { id: "", first: "", last: "Family" };
}

export const famName = (h: Pick<Household, "people">) => headOf(h).last || "Family";

/**
 * The family name saved on each household (households.familyName), so titles,
 * cards and links can show it. Same rule as famName; the website's member
 * server (lib/members/logic.ts familyNameOf) uses the same rule too.
 */
export const familyNameOf = (people: Person[] | undefined) => famName({ people: people || [] });

export const famLabel = (h: Household) => {
    const hd = headOf(h);
    return (hd.last || "") + ", " + (hd.first || "") + " (" + (h.street || "no address") + ")";
};

/** One-line address. */
export const addr = (h: Partial<Household>) =>
    [h.street, [h.city, h.state].filter(Boolean).join(", "), h.zip].filter(Boolean).join(" ").replace(/\s+/g, " ");

/** Phone digits, without a leading US country code. */
export function phoneDigits(x: unknown): string {
    let d = String(x || "").replace(/\D/g, "");
    if (d.length === 11 && d[0] === "1") d = d.slice(1);
    return d;
}

/** (630) 555-0100 for ten digits; anything else is kept as typed. */
export function fmtPhone(v: unknown): string {
    const d = phoneDigits(v);
    return d.length === 10 ? "(" + d.slice(0, 3) + ") " + d.slice(3, 6) + "-" + d.slice(6) : String(v || "").trim();
}

/**
 * One line per family for the Families grid: current members' first names (head first),
 * and the head's phone and email, or the first member who has one.
 */
export function familySummary(h: Pick<Household, "people">): { members: string; phone: string; email: string } {
    const ps = h.people || [];
    const current = ps.some(live) ? ps.filter(live) : ps;
    const head = headOf(h);
    const ordered = [...current].sort((a, b) => Number(b === head) - Number(a === head));
    const names = ordered.map(p => p.first || p.last).filter(Boolean);
    const contact = (key: "phone" | "email") => ([head, ...ordered].find(p => p[key]?.trim())?.[key] ?? "").trim();
    return {
        members: names.length ? `${names.join(", ")} (${names.length})` : "No one listed",
        phone: fmtPhone(contact("phone")),
        email: contact("email")
    };
}

export const EMAIL_RE = /^[^\s@,;]+@[^\s@,;]+\.[a-z]{2,}$/i;

/** Families shown in lists: not archived, with at least one living member. */
export const activeFamilies = (hs: Household[]) => hs.filter(h => !h.archived && (h.people || []).some(live));

/** Every person in non-archived families, with their family. */
export function allPeople(hs: Household[]): { p: Person; h: Household }[] {
    const o: { p: Person; h: Household }[] = [];
    for (const h of hs) {
        if (h.archived) continue;
        for (const p of h.people || []) o.push({ p, h });
    }
    return o;
}

/** A short random id, the same shape the old app used for people. */
export const newId = () => Math.random().toString(36).slice(2, 9) + Date.now().toString(36);

/** Escape text for HTML. */
export const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, c =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" }[c] as string));
