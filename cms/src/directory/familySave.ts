import type { Person } from "./types";
import { familyNameOf } from "./people";

/**
 * What a family's people and name become when the CMS saves it: new people get
 * an id and the status "active", status changes are added to each person's
 * status history (as the old app's person form did), and the family name is
 * set from the head. Kept apart from FireCMS so it can be tested.
 */
export function prepareFamilySave(
    people: Person[] | undefined,
    previous: Person[] | undefined,
    date: string,
    newId: () => string
): { people: Person[]; familyName: string } {
    const before = new Map((previous ?? []).map(p => [p.id, p]));
    const next = (people ?? []).map(p => {
        const old = p.id ? before.get(p.id) : undefined;
        const person: Person = { ...p, id: p.id || newId() };
        if (!old && !person.status) person.status = "active";
        // Also skip when the history already ends with this status, so a save
        // without previous values can never add duplicates.
        const last = person.statusHistory?.[person.statusHistory.length - 1];
        if (person.status && (!old || old.status !== person.status) && last?.status !== person.status) {
            person.statusHistory = [...(person.statusHistory ?? []), { status: person.status, date }];
        }
        return person;
    });
    return { people: next, familyName: familyNameOf(next) };
}
