import type { Household, Person, Tier } from "./types";
import { addr, famName, gradeNum, isKid, live, norm, notReposed, parishMatch, phoneDigits } from "./people";

// Filtering and grouping for the Families page (FamiliesView.tsx).

export type FamilyFilter = {
    q: string;
    /** A person status ("active", "visitor", ...), or "" for any. */
    status: string;
    /** "SMC", "AMC", "both", "unset", or "" for any. */
    parish: string;
    /** A grade number as text ("-1" Pre-K to "12"), or "" for any. */
    grade: string;
    /** An engagement tier, or "" for any. Needs `tiers`. */
    tier: string;
    showArchived: boolean;
};

export const emptyFilter: FamilyFilter = { q: "", status: "", parish: "", grade: "", tier: "", showArchived: false };

/** The people a card shows: everyone not reposed, adults first, then children. */
export function cardPeople(h: Household, now: Date = new Date()): { adults: Person[]; kids: Person[] } {
    const ps = (h.people || []).filter(notReposed);
    return { adults: ps.filter(p => !isKid(p, now)), kids: ps.filter(p => isKid(p, now)) };
}

function matchesText(h: Household, q: string): boolean {
    const words = norm(q).split(" ").filter(Boolean);
    if (!words.length) return true;
    const ps = h.people || [];
    const text = norm([famName(h), addr(h), ...ps.flatMap(p => [p.first, p.last, p.nickname, p.copticName, p.email])].join(" "));
    const digits = phoneDigits(q);
    if (digits.length >= 3 && ps.some(p => phoneDigits(p.phone).includes(digits))) return true;
    return words.every(w => text.includes(w));
}

/**
 * Families matching every filter, by family name then address. A person filter (status,
 * Sunday church, grade, tier) matches a family when anyone current in it matches.
 */
export function filterFamilies(hs: Household[], f: FamilyFilter, tiers: Record<string, Tier> = {}, now: Date = new Date()): Household[] {
    return hs
        .filter(h => f.showArchived || !h.archived)
        .filter(h => matchesText(h, f.q))
        .filter(h => {
            const ps = h.people || [];
            const current = ps.filter(live);
            if (f.status && !ps.some(p => (p.status || "active") === f.status)) return false;
            if (f.parish && !current.some(p => parishMatch(p, f.parish))) return false;
            if (f.grade && !current.some(p => gradeNum(p, now) === Number(f.grade))) return false;
            if (f.tier && !current.some(p => tiers[h.id + ":" + p.id] === f.tier)) return false;
            return true;
        })
        .sort((a, b) => famName(a).localeCompare(famName(b)) || addr(a).localeCompare(addr(b)));
}

/** The Sunday churches of a family's current members: SMC, AMC, or both. */
export function familyParishes(h: Household): { SMC: boolean; AMC: boolean } {
    const ps = (h.people || []).filter(live);
    return {
        SMC: ps.some(p => p.parish === "SMC" || p.parish === "both"),
        AMC: ps.some(p => p.parish === "AMC" || p.parish === "both")
    };
}
