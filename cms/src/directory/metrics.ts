/**
 * The numbers and lists behind the directory's dashboard and visits pages.
 * Pure functions with no Firestore or React, so they can be tested. Every
 * function that depends on the date takes `today` (YYYY-MM-DD) instead of
 * reading the clock.
 *
 * The rules match the old directory app's dashboard:
 * - archived families are left out of everything
 * - "not reviewed": no tier, or a tier last set more than 182 days ago
 * - call list: now Drifting or Disconnected, moved there in the last 60 days
 * - "not visited": no visit logged, or the last one more than 365 days ago
 */
import type { Day, Household, Person, PersonLevel, Tier, Visit } from "./types";
import { TIERS } from "./types";

export const NOT_REVIEWED_DAYS = 182;
export const CALL_LIST_DAYS = 60;
export const CALL_LIST_SIZE = 10;
export const UNVISITED_DAYS = 365;
export const BIRTHDAY_DAYS = 30;
export const RECENT_VISITS_SIZE = 100;

/** One family with its pastoral data (visits and engagement levels). */
export type Family = {
    household: Household;
    visits: Visit[];
    /** Engagement levels by person id, from `pastoral/levels`. */
    levels: Record<string, PersonLevel>;
};

/** A living person in an active family, with their engagement level, if any. */
export type PersonRow = {
    person: Person;
    household: Household;
    level?: PersonLevel;
};

export type VisitRow = { household: Household; visit: Visit };

const pad = (n: number) => String(n).padStart(2, "0");

const dayOf = (d: Date): Day => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** Today's date where the browser is (not UTC), as YYYY-MM-DD. */
export function todayDay(now: Date = new Date()): Day {
    return dayOf(now);
}

/** `day` plus `n` days (negative to go back). Noon avoids daylight-saving edges. */
export function addDays(day: Day, n: number): Day {
    const d = new Date(`${day}T12:00:00`);
    d.setDate(d.getDate() + n);
    return dayOf(d);
}

/**
 * A person counts as a current member unless they have reposed or moved away,
 * as in the old directory app. Used for counts, lists and birthdays.
 */
export const isLiving = (p: Person) => p.status !== "reposed" && p.status !== "moved";

export const activeFamilies = (families: Family[]) => families.filter(f => !f.household.archived);

const hasLiving = (h: Household) => (h.people ?? []).some(isLiving);

/** Living people in active families, each with their engagement level. */
export function livingPeople(families: Family[]): PersonRow[] {
    const rows: PersonRow[] = [];
    for (const f of activeFamilies(families)) {
        for (const person of f.household.people ?? []) {
            if (isLiving(person)) rows.push({ person, household: f.household, level: f.levels[person.id] });
        }
    }
    return rows;
}

/** Active families with at least one living member. */
export function familyCount(families: Family[]): number {
    return activeFamilies(families).filter(f => hasLiving(f.household)).length;
}

const tierOf = (row: PersonRow): Tier => row.level?.tier || "";

/** How many people are at each tier; "" is "Not yet set". */
export function tierCounts(rows: PersonRow[]): Record<Tier, number> {
    const counts = { "": 0 } as Record<Tier, number>;
    for (const t of TIERS) counts[t] = 0;
    for (const row of rows) counts[tierOf(row)] = (counts[tierOf(row)] ?? 0) + 1;
    return counts;
}

/** People with no tier, or whose tier was set more than 182 days ago. */
export function notReviewed(rows: PersonRow[], today: Day): PersonRow[] {
    const cutoff = addDays(today, -NOT_REVIEWED_DAYS);
    return rows.filter(row => {
        if (!tierOf(row)) return true;
        const date = row.level?.tierDate;
        return !!date && date < cutoff;
    });
}

/**
 * People now Drifting or Disconnected whose latest tier change is within the
 * last 60 days, newest tier date first, top 10.
 */
export function callList(rows: PersonRow[], today: Day, size = CALL_LIST_SIZE): PersonRow[] {
    const cutoff = addDays(today, -CALL_LIST_DAYS);
    return rows
        .filter(row => {
            const tier = tierOf(row);
            const history = row.level?.tierHistory ?? [];
            const latest = history[history.length - 1];
            return (tier === "Drifting" || tier === "Disconnected") && !!latest?.date && latest.date >= cutoff;
        })
        .sort((a, b) => (b.level?.tierDate ?? "").localeCompare(a.level?.tierDate ?? ""))
        .slice(0, size);
}

/** Visits in active families that need a follow-up, soonest first; undated last. */
export function openFollowUps(families: Family[]): VisitRow[] {
    const rows: VisitRow[] = [];
    for (const f of activeFamilies(families)) {
        for (const visit of f.visits) if (visit.followUp && !visit.done) rows.push({ household: f.household, visit });
    }
    return rows.sort((a, b) => (a.visit.followUpDate || "9").localeCompare(b.visit.followUpDate || "9"));
}

export const isOverdue = (visit: Visit, today: Day) => !!visit.followUpDate && visit.followUpDate < today;

/** The date of the family's most recent visit, or "" if none. */
export function lastVisit(visits: Visit[]): Day {
    let latest = "";
    for (const v of visits) if (v.date > latest) latest = v.date;
    return latest;
}

/**
 * Active families with a living member whose last visit is more than 365 days
 * ago, or who have never been visited. Never-visited first, then oldest visit.
 */
export function unvisited(families: Family[], today: Day): Family[] {
    const cutoff = addDays(today, -UNVISITED_DAYS);
    return activeFamilies(families)
        .filter(f => hasLiving(f.household))
        .filter(f => {
            const last = lastVisit(f.visits);
            return !last || last < cutoff;
        })
        .sort((a, b) => lastVisit(a.visits).localeCompare(lastVisit(b.visits)));
}

/** Visits in active families, newest first, top 100. */
export function recentVisits(families: Family[], size = RECENT_VISITS_SIZE): VisitRow[] {
    const rows: VisitRow[] = [];
    for (const f of activeFamilies(families)) for (const visit of f.visits) rows.push({ household: f.household, visit });
    return rows.sort((a, b) => b.visit.date.localeCompare(a.visit.date)).slice(0, size);
}

/**
 * Month (0-11), day and birth year from a person's date of birth, or from
 * `bmonth` + `bday` when only the birthday is known. `bmonth` is 0-based
 * (0 = January), as the old app saved it.
 */
export function birthdayOf(p: Person): { m: number; d: number; y: number | null } | null {
    if (p.dob) {
        const d = new Date(`${p.dob}T12:00:00`);
        if (isNaN(d.getTime())) return null;
        return { m: d.getMonth(), d: d.getDate(), y: d.getFullYear() };
    }
    if (p.bmonth !== undefined && p.bmonth !== null && p.bmonth !== "" && p.bday) {
        return { m: Number(p.bmonth), d: Number(p.bday), y: null };
    }
    return null;
}

export type BirthdayRow = PersonRow & {
    /** The next birthday, YYYY-MM-DD. */
    date: Day;
    /** Age they turn, or null without a birth year. */
    turning: number | null;
    /** Days from today; 0 is today. */
    inDays: number;
};

/**
 * Living people in active families with a birthday in the next `days` days,
 * today included, soonest first. Feb 29 birthdays fall on Mar 1 in other
 * years, as in the old app.
 */
export function upcomingBirthdays(families: Family[], today: Day, days = BIRTHDAY_DAYS): BirthdayRow[] {
    const [ty, tm, td] = today.split("-").map(Number);
    const base = new Date(ty, tm - 1, td);
    const out: BirthdayRow[] = [];
    for (const row of livingPeople(families)) {
        const b = birthdayOf(row.person);
        if (!b) continue;
        let next = new Date(base.getFullYear(), b.m, b.d);
        if (next < base) next = new Date(base.getFullYear() + 1, b.m, b.d);
        const inDays = Math.round((next.getTime() - base.getTime()) / 86400000);
        if (inDays <= days) {
            out.push({ ...row, date: dayOf(next), turning: b.y === null ? null : next.getFullYear() - b.y, inDays });
        }
    }
    return out.sort((a, b) => a.inDays - b.inDays);
}

/** "First (Nickname) Last". */
export function fullName(p: Person): string {
    return [p.first, p.nickname ? `(${p.nickname})` : "", p.last].filter(Boolean).join(" ") || "Unnamed";
}

/** The head of the family (or first living member), used to name the family. */
export function headOf(h: Household): Person | undefined {
    const people = h.people ?? [];
    return people.find(p => p.relation === "head" && isLiving(p)) ?? people.find(isLiving) ?? people[0];
}

/** The family's last name, e.g. "Mikhail". */
export const familyName = (h: Household) => headOf(h)?.last || "Family";

/** "Mikhail, George (12 Oak St)", for choosing a family from a list. */
export function familyLabel(h: Household): string {
    const head = headOf(h);
    return `${head?.last ?? ""}, ${head?.first ?? ""} (${h.street || "no address"})`;
}

export const address = (h: Household) =>
    [h.street, [h.city, h.state].filter(Boolean).join(", "), h.zip].filter(Boolean).join(" ").replace(/\s+/g, " ");
