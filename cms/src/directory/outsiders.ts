import type { Household, Outsider, Person, Visit } from "./types";
import { VISIT_TYPES } from "./types";
import { fmtDate, fmtPhone, newId } from "./people";
import { zipLL } from "./geo";

// People who were visited or given communion but have no record in the directory yet
// (OutsidersView.tsx). Their visits wait on the entry and move to a family when it's
// added or linked. Ported from the old directory app's "Not in the directory" panel.

type OutsiderEvent = { date?: string; type?: string; title?: string; where?: string };

const eventsOf = (o: Outsider) => (o.events ?? []) as OutsiderEvent[];

/** "2 communions, 1 visit · last Oct 4, 2026", or "" without any. */
export function outsiderSummary(o: Outsider): string {
    const events = eventsOf(o);
    if (!events.length) return "";
    const communions = events.filter(e => e.type === "Communion").length, visits = events.length - communions;
    const count = (n: number, word: string) => n ? `${n} ${word}${n > 1 ? "s" : ""}` : "";
    const last = events.map(e => e.date || "").sort().pop();
    return [count(communions, "communion"), count(visits, "visit")].filter(Boolean).join(", ") + (last ? ` · last ${fmtDate(last)}` : "");
}

/** Their saved events as pastoral visits. Every event must become a visit, so a bad date is an error, not a skip. */
export function visitsFromOutsider(o: Outsider, personId: string, loggedBy: string): Omit<Visit, "id">[] {
    return eventsOf(o).map(e => {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(e.date || "")) throw new Error(`One of ${o.name}’s visits has no valid date, so nothing was changed.`);
        return {
            date: e.date!,
            type: VISIT_TYPES.find(t => t === e.type) ?? "Other",
            personId,
            notes: e.title ? `From Google Calendar: “${e.title}”.${e.where ? ` At ${e.where}.` : ""}` : "",
            followUp: false, followUpDate: "", done: false, loggedBy
        };
    });
}

/** A first and last name out of entries like "Uncle Mina Sample (Elevate)" or "Mina and Sara Sample". */
export function splitName(name: string): { first: string; last: string } {
    const words = name.replace(/\(.*?\)/g, "").trim().replace(/^(uncle|aunt|tunt|taunt|tante|dr\.?)\s+/i, "")
        .split(/\s+(?:and|&)\s+|,\s*/)[0].trim().split(/\s+/);
    return { first: words[0] || name, last: words.length > 1 ? words[words.length - 1] : "" };
}

/** A new family with this person as its head. */
export function householdFromOutsider(o: Outsider, today: string): Omit<Household, "id"> & { people: Person[] } {
    const { lat, lng, geoPrecision } = zipLL(o.zip);
    return {
        street: o.street || "", city: o.city || "", state: o.state || "IL", zip: o.zip || "",
        lat, lng, geoPrecision: geoPrecision || "", unlisted: false, archived: false,
        people: [{
            id: newId(), ...splitName(o.name), relation: "head", phone: fmtPhone(o.phone),
            status: "active", statusHistory: [{ status: "active", date: today }]
        }]
    };
}
