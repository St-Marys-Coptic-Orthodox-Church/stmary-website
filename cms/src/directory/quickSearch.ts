import type { Household, Person } from "./types";
import { famName, notReposed, phoneDigits } from "./people";
import { normalize } from "./familySearch";

/**
 * Search for the Quick directory page: one box that finds a family by anyone's first or last
 * name, nickname, phone number (digits in any format) or city. Built in the browser from the
 * families the signed-in person can already read. Archived families are left out, and so are
 * reposed people, as on the Families page. The city of an unlisted family is never indexed, so
 * searching a city can't reveal where an unlisted family lives.
 */

export type QuickEntry = {
    h: Household;
    /** The family name, normalized, for ordering. */
    family: string;
    /** Names and (for listed families) the city, as normalized words. */
    words: string[];
    /** Each person's phone as digits, without a leading 1. */
    phones: string[];
    /** Who the card shows: everyone not reposed. */
    people: Person[];
};

export function buildQuickIndex(hs: Household[]): QuickEntry[] {
    return hs.filter(h => !h.archived).map(h => {
        const people = (h.people || []).filter(notReposed);
        const parts: string[] = [famName(h)];
        for (const p of people) parts.push(p.first || "", p.last || "", p.nickname || "");
        if (!h.unlisted) parts.push(h.city || "");
        return {
            h,
            family: normalize(famName(h)),
            words: normalize(parts.join(" ")).split(" ").filter(Boolean),
            phones: people.map(p => phoneDigits(p.phone)).filter(Boolean),
            people
        };
    });
}

export type QuickResult = { entries: QuickEntry[]; total: number };

/** Families matching the search, family-name matches first, then A to Z. */
export function quickSearch(index: QuickEntry[], query: string, limit = 40): QuickResult {
    const raw = query.trim();
    if (!raw) return { entries: [], total: 0 };
    let hits: QuickEntry[];
    if (!/\p{L}/u.test(raw)) {
        // Only digits and punctuation: a phone number, typed in any format.
        const d = phoneDigits(raw);
        if (d.length < 3) return { entries: [], total: 0 };
        hits = index.filter(e => e.phones.some(p => p.includes(d)));
    } else {
        const words = normalize(raw).split(" ").filter(Boolean);
        if (!words.length) return { entries: [], total: 0 };
        hits = index.filter(e => words.every(w => /^\d+$/.test(w)
            ? e.phones.some(p => p.includes(w))
            : e.words.some(t => t.startsWith(w))));
    }
    const first = normalize(raw).split(" ")[0] || "";
    const rank = (e: QuickEntry) => e.family.startsWith(first) ? 0 : 1;
    hits.sort((a, b) => rank(a) - rank(b) || a.family.localeCompare(b.family));
    return { entries: hits.slice(0, limit), total: hits.length };
}

const ORDER: Record<string, number> = { head: 0, spouse: 1 };

/** Head of household and spouse first, then the others in the order they are stored. */
export function orderMembers(people: Person[]): Person[] {
    return people.map((p, i) => ({ p, i })).sort((a, b) =>
        (ORDER[a.p.relation || ""] ?? 2) - (ORDER[b.p.relation || ""] ?? 2) || a.i - b.i).map(x => x.p);
}

/** A phone number reduced to what tel: and sms: links accept. */
export const dialOf = (phone: string | undefined): string => (phone || "").replace(/[^\d+]/g, "");
