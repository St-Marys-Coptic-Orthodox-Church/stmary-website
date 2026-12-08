import type { Person } from "./types";
import { familyNameOf } from "./people";

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/**
 * The form's people, with changes saved by someone else since the form was
 * opened kept. A member may link their account, edit their details or add a
 * child on the website while clergy have the family open; the form still holds
 * the old list and would overwrite those. So: a field clergy didn't change
 * takes the stored value, and people added meanwhile stay. People clergy
 * removed stay removed.
 */
export function keepNewerChanges(form: Person[], opened: Person[], stored: Person[]): Person[] {
    const openedById = new Map(opened.map(p => [p.id, p]));
    const storedById = new Map(stored.map(p => [p.id, p]));
    const merged = form.map(p => {
        const was = p.id ? openedById.get(p.id) : undefined;
        const now = p.id ? storedById.get(p.id) : undefined;
        if (!was || !now) return p;
        const out: Record<string, unknown> = { ...p };
        for (const key of new Set([...Object.keys(was), ...Object.keys(now)])) {
            const k = key as keyof Person;
            if (same(p[k], was[k]) && !same(now[k], was[k])) {
                if (now[k] === undefined) delete out[key];
                else out[key] = now[k];
            }
        }
        return out as Person;
    });
    const added = stored.filter(p => p.id && !openedById.has(p.id) && !form.some(f => f.id === p.id));
    return [...merged, ...added];
}

/**
 * What a family's people and name become when the CMS saves it: changes saved
 * elsewhere meanwhile are kept (see keepNewerChanges), new people get an id
 * and the status "active", status changes are added to each person's status
 * history (as the old app's person form did), and the family name is set from
 * the head. Kept apart from FireCMS so it can be tested.
 */
export function prepareFamilySave(
    people: Person[] | undefined,
    previous: Person[] | undefined,
    date: string,
    newId: () => string,
    stored?: Person[]
): { people: Person[]; familyName: string } {
    const before = new Map((previous ?? []).map(p => [p.id, p]));
    const current = stored && previous ? keepNewerChanges(people ?? [], previous, stored) : people ?? [];
    const next = current.map(p => {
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
