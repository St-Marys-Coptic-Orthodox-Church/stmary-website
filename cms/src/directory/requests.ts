/**
 * Corrections suggested from other apps (directoryRequests): comparing them with the directory
 * and working out what approving one saves. Pure logic; the page is tools/RequestsView.tsx.
 */
import { repin } from "./geo";
import { EMAIL_RE, fmtPhone, phoneDigits } from "./people";
import type { Household, RequestField, RequestValues } from "./types";

export const REQUEST_FIELDS: [RequestField, string][] = [
    ["phone", "Phone"], ["email", "Email"], ["street", "Street"], ["city", "City"], ["state", "State"], ["zip", "ZIP"]
];

const onPerson = (f: RequestField): f is "phone" | "email" => f === "phone" || f === "email";
const fieldsOf = (v: RequestValues) => REQUEST_FIELDS.map(([f]) => f).filter(f => v[f] !== undefined);

/** Whether a request changes the address, which is the whole family's. */
export const changesAddress = (v: RequestValues) => fieldsOf(v).some(f => !onPerson(f));

/** What the directory holds now for the fields in `changes`; null if the person is no longer in the family. */
export function currentFor(h: Household | undefined, personId: string, changes: RequestValues): RequestValues | null {
    const p = h?.people?.find(x => x.id === personId);
    if (!h || !p) return null;
    return Object.fromEntries(fieldsOf(changes).map(f => [f, (onPerson(f) ? p[f] : h[f]) || ""]));
}

export const sameValues = (a: RequestValues, b: RequestValues) =>
    REQUEST_FIELDS.every(([f]) => (a[f] ?? "") === (b[f] ?? ""));

/** The values to save, tidied; throws with what's wrong. The reviewer may have edited them. */
export function checkValues(v: RequestValues): RequestValues {
    const out: RequestValues = Object.fromEntries(fieldsOf(v).map(f => [f, v[f]!.trim()]));
    if (out.phone) {
        if (phoneDigits(out.phone).length !== 10) throw new Error("The phone number needs 10 digits.");
        out.phone = fmtPhone(out.phone);
    }
    if (out.email) {
        out.email = out.email.toLowerCase();
        if (!EMAIL_RE.test(out.email)) throw new Error("That doesn’t look like an email address.");
    }
    if (fieldsOf(out).some(f => !onPerson(f) && !out[f])) throw new Error("Fill in the whole address.");
    return out;
}

/**
 * The household fields to save for an approved request. Refuses if the directory no longer holds
 * what the reviewer saw (`seen`), so a newer edit is never overwritten unnoticed. A new address
 * moves the map pin, as it does when a family is edited by hand.
 */
export function applyRequest(h: Household, personId: string, values: RequestValues, seen: RequestValues): Partial<Household> {
    const now = currentFor(h, personId, values);
    if (!now) throw new Error("This person is no longer in that family.");
    if (!sameValues(now, seen)) throw new Error("The directory changed while you were looking. Check the new values and try again.");
    const patch: Partial<Household> = {};
    const person: RequestValues = {};
    for (const f of fieldsOf(values)) {
        if (onPerson(f)) person[f] = values[f];
        else patch[f] = values[f];
    }
    if (Object.keys(person).length) patch.people = h.people!.map(p => (p.id === personId ? { ...p, ...person } : p));
    return changesAddress(values) ? { ...patch, ...repin({ ...h, ...patch }, h) } : patch;
}
