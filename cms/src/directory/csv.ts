/**
 * CSV for the directory: the directory export, the import template, and
 * reading an import file. Ported from the old directory app.
 *
 * The export never includes engagement tiers or visits (those aren't on the
 * household at all), and leaves out unlisted families' addresses.
 * Imports never set tiers either: those belong in pastoral/levels.
 */
import type { Household, Intake, Person, Relation, Status } from "./types";
import { RANKS } from "./types";
import {
    activeFamilies, ageBand, allPeople, bdayText, BANDS, famName, isoDay, live, MONTHS, newId, norm, pad,
    parishName, relLabel, statName
} from "./people";
import { zipLL } from "./geo";

// A cell starting with one of these is a formula in Excel and Google Sheets.
// Names and notes now come from people signing up on the website, so a value
// like =HYPERLINK(...) must stay text. A leading ' does that (spreadsheets hide
// it), and parseCSV takes it off again. It also keeps "+1 224…" phones intact.
const FORMULA_START = /^[=+\-@\t\r]/;

export function csvCell(v: unknown): string {
    let s = v == null ? "" : String(v);
    if (FORMULA_START.test(s)) s = "'" + s;
    return /[",\n\r]/.test(s) ? "\"" + s.replace(/"/g, "\"\"") + "\"" : s;
}

/** Undoes csvCell's formula guard on a cell read back in. */
const unguard = (c: string) => (c.startsWith("'") && FORMULA_START.test(c.slice(1)) ? c.slice(1) : c);

export const toCSV = (rows: unknown[][]) => rows.map(r => r.map(csvCell).join(",")).join("\r\n");

/** Rows and cells of a CSV file. Handles quotes, doubled quotes, CRLF and a leading BOM. */
export function parseCSV(text: string): string[][] {
    const rows: string[][] = [];
    let r: string[] = [], c = "", q = false;
    const t = text.replace(/^\uFEFF/, "");
    for (let i = 0; i < t.length; i++) {
        const ch = t[i];
        if (q) {
            if (ch === "\"") {
                if (t[i + 1] === "\"") { c += "\""; i++; } else q = false;
            } else c += ch;
        } else if (ch === "\"") q = true;
        else if (ch === ",") { r.push(unguard(c)); c = ""; }
        else if (ch === "\n" || ch === "\r") {
            if (ch === "\r" && t[i + 1] === "\n") i++;
            r.push(unguard(c)); rows.push(r); r = []; c = "";
        } else c += ch;
    }
    if (c !== "" || r.length) { r.push(unguard(c)); rows.push(r); }
    return rows;
}

export const DIRECTORY_HEAD = ["Family", "Street", "City", "State", "Zip", "First name", "Nickname", "Last name",
    "Coptic name", "Relation", "Born", "Birthday", "Age group", "Sex", "Phone", "Email", "Occupation", "Deacon rank",
    "Status", "Sunday church", "Service interests"];

/** The directory CSV: one row per living member, unlisted families without their address. */
export function dirRows(households: Household[], now: Date = new Date()): string[][] {
    const rows: string[][] = [DIRECTORY_HEAD];
    const people = allPeople(households).sort((a, b) => famName(a.h).localeCompare(famName(b.h)));
    for (const { p, h } of people) {
        if (!live(p)) continue;
        const u = !!h.unlisted;
        rows.push([famName(h), u ? "" : h.street || "", u ? "" : h.city || "", u ? "" : h.state || "", u ? "" : h.zip || "",
            p.first || "", p.nickname || "", p.last || "", p.copticName || "", relLabel(p), p.dob || "", bdayText(p),
            ageBand(p, now), p.sex || "", p.phone || "", p.email || "", p.occupation || "", p.rank || "",
            statName(p.status), parishName(p.parish), p.interests || ""]);
    }
    return rows;
}

/** Import columns. Same as the old app's template, without the tier column. */
export const TEMPLATE_HEAD = ["household", "street", "city", "state", "zip", "lat", "lng", "unlisted", "first",
    "nickname", "last", "coptic_name", "dob", "age_group", "birthday", "sex", "relation", "by_marriage", "phone", "email",
    "occupation", "rank", "status", "grade_override", "interests", "sunday_church"];

/** A template with a made-up example family. */
export function templateCSV(): string {
    const row = (o: Record<string, string>) => TEMPLATE_HEAD.map(k => o[k] || "");
    return toCSV([TEMPLATE_HEAD,
        row({ household: "Sample", street: "100 Example Ln", city: "Sampletown", state: "IL", zip: "60108", unlisted: "no",
            first: "Peter", last: "Sample", dob: "1980-01-15", sex: "M", relation: "head", phone: "630-555-0100",
            email: "peter@example.com", occupation: "Teacher", status: "1st Church", sunday_church: "SMC" }),
        row({ household: "Sample", street: "100 Example Ln", city: "Sampletown", state: "IL", zip: "60108",
            first: "Mary", last: "Sample", dob: "1982-06-30", sex: "F", relation: "spouse", status: "1st Church",
            sunday_church: "SMC" })]);
}

const yes = (s: string) => /^(y|yes|true|1)/i.test(s);

export function normRel(s: string): Relation {
    const m: Record<string, Relation> = {
        "head": "head", "head of household": "head", "husband": "spouse", "wife": "spouse", "spouse": "spouse",
        "son": "son", "daughter": "daughter", "father": "father", "mother": "mother", "brother": "brother",
        "sister": "sister", "grandfather": "grandfather", "grandmother": "grandmother", "grandson": "grandson",
        "granddaughter": "granddaughter", "guardian": "ward", "ward": "ward", "guardian or ward": "ward",
        "other": "other", "other relative": "other"
    };
    return m[norm(s)] || "other";
}

export function normStatus(s: string): Status {
    const k = norm(s);
    if (k.startsWith("visit")) return "visitor";
    if (k.startsWith("2") || k.startsWith("second")) return "second";
    if (k.startsWith("moved")) return "moved";
    if (k.startsWith("repos")) return "reposed";
    return "active";
}

export function normBand(s: string): string {
    const k = norm(s);
    if (!k) return "";
    if (/under|child|kid/.test(k)) return BANDS[0];
    const m = k.match(/\d+/);
    if (!m) return "";
    const n = Number(m[0]);
    return n >= 60 ? BANDS[4] : n >= 51 ? BANDS[3] : n >= 30 ? BANDS[2] : n >= 18 ? BANDS[1] : BANDS[0];
}

/** "3/14" or "Mar 14" as month (0-11) and day, or blanks. */
export function normMD(s: string): { m: number | ""; d: number | "" } {
    s = String(s || "").trim();
    let m = s.match(/^(\d{1,2})[/-](\d{1,2})$/);
    if (m && Number(m[1]) >= 1 && Number(m[1]) <= 12 && Number(m[2]) >= 1 && Number(m[2]) <= 31) return { m: Number(m[1]) - 1, d: Number(m[2]) };
    m = s.match(/^([A-Za-z]{3,})\.?\s+(\d{1,2})$/);
    if (m) {
        const mon = m[1];
        const i = MONTHS.findIndex(x => x.toLowerCase().startsWith(mon.toLowerCase().slice(0, 3)));
        if (i >= 0) return { m: i, d: Number(m[2]) };
    }
    return { m: "", d: "" };
}

/** YYYY-MM-DD from "2010-3-4" or "3/4/2010" (two-digit years: over 30 means 19xx). */
export function normDate(s: string): string {
    s = (s || "").trim();
    if (!s) return "";
    const ok = (y: number, mo: number, d: number) => {
        const t = new Date(y, mo - 1, d);
        return t.getFullYear() === y && t.getMonth() === mo - 1 && t.getDate() === d;
    };
    let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
    if (m) return ok(+m[1], +m[2], +m[3]) ? m[1] + "-" + pad(m[2]) + "-" + pad(m[3]) : "";
    m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
    if (m) {
        let y = Number(m[3]);
        if (y < 100) y += y > 30 ? 1900 : 2000;
        return ok(y, +m[1], +m[2]) ? y + "-" + pad(m[1]) + "-" + pad(m[2]) : "";
    }
    return "";
}

/** A deacon rank from free text: an exact or leading match first ("deacon" is Deacon, not Subdeacon). */
export function normRank(s: string): string {
    const k = norm(s);
    if (!k) return "";
    const ranks = RANKS.filter(Boolean);
    return ranks.find(x => norm(x) === k) || ranks.find(x => norm(x).startsWith(k)) || ranks.find(x => norm(x).includes(k)) || "";
}

export function normParish(s: string): "" | "SMC" | "AMC" | "both" {
    const k = norm(s);
    if (!k) return "";
    const a = /\b(smc|st mary|saint mary)\b/.test(k), b = /\b(amc|archangel|michael)\b/.test(k);
    return (a && b) || /both/.test(k) ? "both" : a ? "SMC" : b ? "AMC" : "";
}

/** A family read from an import file, not saved yet. */
export type ImportFamily = Omit<Household, "id"> & { people: Person[]; rows: number };

/** Drop empty strings and undefined, so saved records stay tidy. */
function compact<T extends object>(o: T): T {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(o)) if (v !== "" && v !== undefined) out[k] = v;
    return out as T;
}

/**
 * Families from an import file. One row per person; rows with the same
 * household value, or the same street and ZIP, become one family. Missing
 * map coordinates are filled from the ZIP code.
 */
export function importParse(text: string, now: Date = new Date()): ImportFamily[] {
    const rows = parseCSV(text);
    if (rows.length < 2) throw new Error("The file has no data rows.");
    const head = rows[0].map(x => x.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, ""));
    if (!head.includes("first") || !head.includes("last"))
        throw new Error("The file needs first and last columns. Download the template to see the layout.");
    const get = (r: string[], k: string) => { const i = head.indexOf(k); return i < 0 ? "" : (r[i] || "").trim(); };
    const groups = new Map<string, ImportFamily>();
    const t = isoDay(now);
    for (const r of rows.slice(1)) {
        if (r.every(c => !String(c).trim())) continue;
        const key = get(r, "household") || (norm(get(r, "street")) + "|" + norm(get(r, "zip")));
        if (!groups.has(key)) {
            const zip = get(r, "zip");
            const ll = zipLL(zip, get(r, "lat"), get(r, "lng"));
            groups.set(key, compact({
                street: get(r, "street"), city: get(r, "city"), state: get(r, "state") || "IL", zip,
                lat: ll.lat, lng: ll.lng, geoPrecision: ll.geoPrecision,
                unlisted: yes(get(r, "unlisted")), archived: false, people: [], rows: 0
            }) as ImportFamily);
        }
        const g = groups.get(key)!;
        const status = normStatus(get(r, "status"));
        const md = normMD(get(r, "birthday"));
        const rankText = norm(get(r, "rank"));
        const sex = (get(r, "sex")[0] || "").toUpperCase().replace(/[^MF]/, "") as "M" | "F" | "";
        g.rows++;
        g.people.push(compact<Person>({
            id: newId(), first: get(r, "first"), nickname: get(r, "nickname"), last: get(r, "last"),
            copticName: get(r, "coptic_name"), dob: normDate(get(r, "dob")), ageGroup: normBand(get(r, "age_group")),
            bmonth: md.m, bday: md.d, sex, relation: normRel(get(r, "relation")),
            byMarriage: yes(get(r, "by_marriage")) || undefined, phone: get(r, "phone"), email: get(r, "email"),
            occupation: get(r, "occupation"),
            rank: normRank(rankText),
            gradeOverride: get(r, "grade_override"), interests: get(r, "interests"),
            parish: normParish(get(r, "sunday_church")), status, statusHistory: [{ status, date: t }]
        }));
    }
    return [...groups.values()];
}

/** What to save for an imported family: the household, without the row count. */
export function importHousehold(f: ImportFamily): Omit<Household, "id"> {
    const { rows: _rows, ...h } = f;
    return h;
}

/** An intake entry for an imported family, for clergy to review. */
export function importIntake(f: ImportFamily, receivedAt: string): Omit<Intake, "id"> {
    const household = compact({ street: f.street, city: f.city, state: f.state, zip: f.zip, lat: f.lat, lng: f.lng,
        geoPrecision: f.geoPrecision, unlisted: f.unlisted });
    return { status: "pending", receivedAt, source: "CSV import", household, people: f.people };
}

/** Families in the phone list and directory: the same set the old app printed. */
export const listedFamilies = (hs: Household[]) => activeFamilies(hs).sort((a, b) => famName(a).localeCompare(famName(b)));
