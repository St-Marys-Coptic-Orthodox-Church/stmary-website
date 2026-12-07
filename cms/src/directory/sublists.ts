/**
 * Sublists (saved groups) and printed lists, ported from the old directory
 * app's matchFilter, members, roster and phone list.
 *
 * Saved sublists keep the old shape so moved-over documents still work:
 * { name, type: "static" | "auto", filter, memberIds, archived, created }.
 * Engagement tiers aren't on people any more; the tier filter reads them
 * through `tierOf`, which the caller fills from pastoral/levels.
 */
import type { Household, Person, Sublist, Tier } from "./types";
import { miles, withPlace } from "./geo";
import {
    addr, age, allPeople, esc, famName, fullName, gradeLabel, gradeNum, headOf, isKid, live, norm, parishMatch, ageRange
} from "./people";
import { listedFamilies } from "./csv";

export type SublistFilter = {
    gradeMin?: string | number;
    gradeMax?: string | number;
    ageMin?: string | number;
    ageMax?: string | number;
    sex?: string;
    /** "" any, "any" anyone with a rank, or one rank. */
    rank?: string;
    /** "" any, "unset" no tier yet, or one tier. */
    tier?: string;
    parish?: string;
    interest?: string;
    text?: string;
    nearHid?: string;
    miles?: string | number;
    /** Statuses to include. Empty means everyone living (not reposed or moved). */
    status?: string[];
};

export type SavedSublist = Sublist & {
    type?: "static" | "auto" | string;
    filter?: SublistFilter;
    memberIds?: string[];
    created?: string;
};

export type FilterContext = {
    households: Household[];
    /** A person's engagement tier, from pastoral/levels. Needed only for the tier filter. */
    tierOf?: (hid: string, pid: string) => Tier | undefined;
    now?: Date;
};

const set = (v: unknown) => v !== "" && v != null;

export const usesTier = (f: SublistFilter | undefined) => !!f?.tier;

export function matchFilter(f: SublistFilter, p: Person, h: Household, ctx: FilterContext): boolean {
    const now = ctx.now || new Date();
    if (h.archived) return false;
    if (f.status && f.status.length) { if (!f.status.includes(p.status || "active")) return false; }
    else if (!live(p)) return false;
    if (set(f.gradeMin) || set(f.gradeMax)) {
        const g = gradeNum(p, now);
        if (g === null) return false;
        if (set(f.gradeMin) && g < Number(f.gradeMin)) return false;
        if (set(f.gradeMax) && g > Number(f.gradeMax)) return false;
    }
    if (set(f.ageMin) || set(f.ageMax)) {
        const rg = ageRange(p, now);
        if (!rg) return false;
        if (set(f.ageMin) && rg[1] < Number(f.ageMin)) return false;
        if (set(f.ageMax) && rg[0] > Number(f.ageMax)) return false;
    }
    if (f.sex && p.sex !== f.sex) return false;
    if (f.rank === "any" && !p.rank) return false;
    if (f.rank && f.rank !== "any" && p.rank !== f.rank) return false;
    if (f.tier) {
        const t = ctx.tierOf?.(h.id, p.id) || "";
        if (f.tier === "unset" ? !!t : t !== f.tier) return false;
    }
    if (f.parish && !parishMatch(p, f.parish)) return false;
    if (f.interest && !norm(p.interests).includes(norm(f.interest))) return false;
    if (f.text && !norm(fullName(p) + " " + (p.copticName || "") + " " + addr(h)).includes(norm(f.text))) return false;
    if (f.nearHid) {
        const c = ctx.households.find(x => x.id === f.nearHid);
        if (c) {
            const d = miles(withPlace(c), withPlace(h));
            if (d === null || d > Number(f.miles || 5)) return false;
        }
    }
    return true;
}

export type Member = { p: Person; h: Household };

const byName = (a: Member, b: Member) =>
    (a.p.last || "").localeCompare(b.p.last || "") || (a.p.first || "").localeCompare(b.p.first || "");

/** Everyone who matches a filter, by last name. */
export const matching = (f: SublistFilter, ctx: FilterContext): Member[] =>
    allPeople(ctx.households).filter(x => matchFilter(f, x.p, x.h, ctx)).sort(byName);

/** A sublist's people: by its filter when auto-updating, else its saved member ids. */
export function members(s: SavedSublist, ctx: FilterContext): Member[] {
    if (s.type === "auto") return matching(s.filter || {}, ctx);
    const ids = new Set(s.memberIds || []);
    return allPeople(ctx.households).filter(x => ids.has(x.p.id)).sort(byName);
}

/** Living people in the given families: what "Save as a sublist" stores from Nearby. */
export const livingIds = (hs: Household[]) => hs.flatMap(h => (h.people || []).filter(live).map(p => p.id));

const ageText = (p: Person, now: Date) => { const a = age(p.dob, now); return a === null ? p.ageGroup || "" : String(a); };

/** Roster CSV rows: name, age, grade, phone, email, family. */
export function rosterRows(ms: Member[], now: Date = new Date()): string[][] {
    return [["Name", "Age", "Grade", "Phone", "Email", "Family"],
        ...ms.map(({ p, h }) => [fullName(p), ageText(p, now), gradeLabel(gradeNum(p, now)), p.phone || "", p.email || "", famName(h)])];
}

const page = (title: string, style: string, body: string) =>
    "<!doctype html><html><head><meta charset=\"utf-8\"><title>" + esc(title) + "</title><style>" + style + "</style></head><body>" + body + "</body></html>";

/** A printable roster page. */
export function rosterHTML(name: string, ms: Member[], now: Date = new Date()): string {
    return page(name, "body{font-family:sans-serif}table{border-collapse:collapse}td,th{border:1px solid #999;padding:6px;text-align:left}",
        "<h1>" + esc(name) + "</h1><table><tr><th>Name</th><th>Age</th><th>Grade</th><th>Phone</th></tr>"
        + ms.map(({ p }) => "<tr><td>" + esc(fullName(p)) + "</td><td>" + esc(ageText(p, now)) + "</td><td>"
            + esc(gradeLabel(gradeNum(p, now))) + "</td><td>" + esc(p.phone || "") + "</td></tr>").join("") + "</table>");
}

/** The phone list's family entries. Living members only, unlisted addresses withheld, no tiers or visits. */
export function phoneListBody(hs: Household[], now: Date = new Date()): string {
    return "<div class=\"plist\">" + listedFamilies(hs).map(h => {
        const ps = (h.people || []).filter(live);
        const adults = ps.filter(p => !isKid(p, now)).map(p => p.first).join(" and ") || headOf(h).first || "";
        return "<div class=\"fam\"><b>" + esc(famName(h)) + "</b>, " + esc(adults) + "<br>"
            + (h.unlisted ? "Address withheld" : esc(addr(h))) + "<br>"
            + ps.filter(p => p.phone).map(p => esc(p.first) + ": " + esc(p.phone)).join("; ") + "<br>"
            + "Children: " + (esc(ps.filter(p => isKid(p, now)).map(p => p.first).join(", ")) || "none") + "</div>";
    }).join("") + "</div>";
}

/** The whole printable phone list page. */
export const phoneListHTML = (hs: Household[], now: Date = new Date()) =>
    page("Phone list", "body{font-family:sans-serif}.fam{break-inside:avoid;margin-bottom:12px}.plist{columns:2;font-size:13px}",
        "<h1>Parish phone list</h1>" + phoneListBody(hs, now));
