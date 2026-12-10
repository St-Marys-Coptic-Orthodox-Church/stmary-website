import type { Household, Tier } from "./types";
import { addr, age, ageBand, fullName, gradeLabel, gradeNum, norm, phoneDigits } from "./people";
import { matching, type Member } from "./sublists";

// Filtering for the People page (PeopleView.tsx). The same filter as sublists, plus a wider
// search and age groups.

export type PeopleFilter = {
    q: string;
    /** A person status, or "" for everyone living. */
    status: string;
    /** A tier, "unset", or "" for any. */
    tier: string;
    /** A deacon rank, "any" for anyone with one, or "". */
    rank: string;
    /** An age group, "unknown", or "" for any. */
    band: string;
    sex: string;
    parish: string;
    /** A grade number as text ("-1" Pre-K to "12"), or "" for any. */
    grade: string;
};

export const emptyPeopleFilter: PeopleFilter = { q: "", status: "", tier: "", rank: "", band: "", sex: "", parish: "", grade: "" };

/** People in active families matching every filter, by last name. `tiers` is keyed "familyId:personId". */
export function filterPeople(households: Household[], f: PeopleFilter, tiers: Record<string, Tier>, now: Date = new Date()): Member[] {
    const words = norm(f.q).split(" ").filter(Boolean);
    const digits = phoneDigits(f.q);
    return matching({
        status: f.status ? [f.status] : [], tier: f.tier, rank: f.rank, sex: f.sex, parish: f.parish,
        gradeMin: f.grade, gradeMax: f.grade
    }, { households, tierOf: (hid, pid) => tiers[hid + ":" + pid], now }).filter(({ p, h }) => {
        if (f.band && (ageBand(p, now) || "unknown") !== f.band) return false;
        if (digits.length >= 3 && phoneDigits(p.phone).includes(digits)) return true;
        const text = norm([fullName(p), p.copticName, p.email, p.occupation, p.interests, addr(h)].join(" "));
        return words.every(w => text.includes(w));
    });
}

/** "9 · 4th grade", "42", or the age group when the birthday isn't known. */
export function ageAndGrade({ p }: Pick<Member, "p">, now: Date = new Date()): string {
    const a = age(p.dob, now);
    const g = gradeNum(p, now);
    const school = g !== null && (a !== null ? a < 19 : p.ageGroup === "Under 18");
    return [a ?? p.ageGroup, school && gradeLabel(g) + (g > 0 ? " grade" : "")].filter(v => v || v === 0).join(" · ");
}
