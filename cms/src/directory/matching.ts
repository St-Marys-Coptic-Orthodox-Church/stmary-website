/**
 * Matching intake entries to families already in the directory, and building
 * what to save when an entry is added or merged. Ported from the old app's
 * samePerson, findMatch, intakeNew and intakeMerge.
 */
import type { Household, Intake, Person } from "./types";
import { bdayMD, gradeNum, headOf, live, newId, norm, notReposed, parseGrade } from "./people";
import { mergePerson } from "./health";
import { zipLL } from "./geo";

const dig = (x: unknown) => String(x || "").replace(/\D/g, "").slice(-10);

/** Same name, or same birthday with the same first name, phone or email. */
export function samePerson(a: Person, b: Person): boolean {
    return norm(a.first + " " + a.last) === norm(b.first + " " + b.last)
        || (!!a.dob && a.dob === b.dob && (norm(a.first) === norm(b.first)
            || (!!dig(a.phone) && dig(a.phone) === dig(b.phone))
            || (!!a.email && norm(a.email) === norm(b.email))));
}

/**
 * The family an intake entry most likely belongs to: one that has a matching
 * person, else one at the same street (and ZIP), else one whose head has the
 * same last name in the same ZIP.
 */
export function findMatch(d: Intake, households: Household[]): Household | null {
    const hs = households.filter(h => !h.archived);
    for (const h of hs) if ((d.people || []).some(p => (h.people || []).some(q => samePerson(p, q)))) return h;
    const st = norm(d.household?.street), zip = norm(d.household?.zip);
    const last = norm(((d.people || [])[0] || {}).last);
    for (const h of hs) if (st && norm(h.street) === st && (!zip || norm(h.zip) === zip)) return h;
    for (const h of hs) if (last && norm(headOf(h).last) === last && zip && norm(h.zip) === zip) return h;
    return null;
}

/**
 * A form's grade ("5th") as the number the directory keeps, and only when it differs from the
 * birthday's grade: an override stays fixed, while the birthday's grade moves up each year.
 */
function withGrade(p: Person, now: Date): Person {
    const { gradeOverride, ...rest } = p;
    const grade = parseGrade(gradeOverride);
    return grade === null || grade === gradeNum(rest, now) ? rest : { ...rest, gradeOverride: grade };
}

/**
 * The entry's people, with the member account (`uid`) of whoever sent it kept on
 * the person it belongs to: anyone who already carries it, else the head, else
 * the first person.
 */
export function intakePeople(d: Intake, now: Date = new Date()): Person[] {
    const people = (d.people || []).map(p => withGrade({ ...p, id: p.id || newId() }, now));
    if (!d.uid || people.some(p => p.uid === d.uid)) return people;
    const i = Math.max(0, people.findIndex(p => p.relation === "head"));
    if (people[i] && !people[i].uid) people[i] = { ...people[i], uid: d.uid };
    return people;
}

const HOUSEHOLD_FIELDS = ["street", "city", "state", "zip", "lat", "lng", "geoPrecision", "unlisted"] as const;

/** A new family from an intake entry (without an id), with map coordinates filled from the ZIP. */
export function householdFromIntake(d: Intake): Omit<Household, "id"> {
    const src = (d.household || {}) as Record<string, unknown>;
    const h: Record<string, unknown> = {};
    for (const f of HOUSEHOLD_FIELDS) if (src[f] !== undefined && src[f] !== "") h[f] = src[f];
    const ll = zipLL(h.zip, h.lat, h.lng);
    h.lat = ll.lat;
    h.lng = ll.lng;
    if (ll.geoPrecision) h.geoPrecision = ll.geoPrecision;
    else if (ll.lat === null) delete h.geoPrecision;
    const people = intakePeople(d);
    // A website sign-up's sender is the new family's first member, so its owner.
    const owner = d.uid && people.some(p => p.uid === d.uid) ? { ownerUid: d.uid } : {};
    return { ...h, unlisted: !!h.unlisted, archived: false, people, ...owner } as Omit<Household, "id">;
}

/** The family's owner, if it's still linked to a current member (as the website decides it). */
function currentOwner(h: Household): string | null {
    const uid = h.ownerUid;
    return uid && (h.people || []).some(p => p.uid === uid && live(p)) ? uid : null;
}

/** Birthdays that can't belong to one person, such as a father's and a son's with the same name. */
function birthdaysDiffer(a: Person, b: Person): boolean {
    const x = bdayMD(a), y = bdayMD(b);
    return !!x && !!y && (x.m !== y.m || x.d !== y.d || (!!x.y && !!y.y && x.y !== y.y));
}

/**
 * The family's people after merging an entry into it: people not already there
 * are added (a second head becomes "other"), and the sender's account is linked
 * to the matching person who is already there, if they have none. Someone already
 * there also gets the details they're missing (`filled` counts them), but only when
 * they are clearly the same person; nothing they have is replaced. A family with
 * no current owner gets the sender as its owner.
 */
export function mergeIntake(h: Household, d: Intake): { people: Person[]; added: Person[]; filled: number; ownerUid?: string } {
    const existing = h.people || [];
    const incoming = intakePeople(d);
    const hasHead = existing.some(p => p.relation === "head" && live(p));
    const added = incoming
        .filter(p => !existing.some(q => samePerson(p, q)))
        .map(p => p.relation === "head" && hasHead ? { ...p, relation: "other" as const } : p);
    const people = existing.map(q => {
        const match = incoming.find(p => p.uid && samePerson(p, q));
        const linked = match && !q.uid ? { ...q, uid: match.uid } : q;
        const same = incoming.filter(p => samePerson(p, q));
        const sure = same.length === 1 && existing.filter(e => samePerson(same[0], e)).length === 1
            && notReposed(q) && !birthdaysDiffer(same[0], q);
        return sure ? mergePerson(linked, same[0]) : linked;
    });
    const filled = people.filter((p, i) => JSON.stringify(p) !== JSON.stringify(existing[i])).length;
    const all = [...people, ...added];
    // If the family has no owner yet, the sender becomes it, as on the website.
    const owner = !currentOwner(h) && d.uid && all.some(p => p.uid === d.uid && live(p)) ? { ownerUid: d.uid } : {};
    return { people: all, added, filled, ...owner };
}
