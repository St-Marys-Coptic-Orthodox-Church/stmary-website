import type { Household, Person } from "./types";

// Small helpers shared by the directory's collections. They follow the old
// directory app, so data written here looks the same as data it wrote.

const pad = (n: number) => String(n).padStart(2, "0");

/** Today as YYYY-MM-DD in local time (not UTC, which is tomorrow on US evenings). */
export function today(): string {
    const d = new Date();
    return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
}

/** A short random id, the same style the old app used for people and visits. */
export function uid(): string {
    return Math.random().toString(36).slice(2, 9) + Date.now().toString(36);
}

export const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

const living = (p: Person) => p.status !== "reposed" && p.status !== "moved";

/** The head of household: the living head, else the first living person, else anyone. */
export function headOf(h: Pick<Household, "people">): Partial<Person> {
    const people = h.people ?? [];
    return people.find(p => p.relation === "head" && living(p))
        ?? people.find(living)
        ?? people[0]
        ?? {};
}

/** "Gerges family": the head's last name, as the old app named families. */
export function familyName(h: Pick<Household, "people">): string {
    return headOf(h).last || "Family";
}

export function fullName(p: Partial<Person>): string {
    return [p.first, p.last].filter(Boolean).join(" ") || "Unnamed";
}

export function addressLine(h: Partial<Household>): string {
    return [h.street, [h.city, h.state].filter(Boolean).join(", "), h.zip].filter(Boolean).join(" ") || "No address";
}

/** The signed-in person's email in lowercase, as the Firestore rules compare it. */
export function emailOf(user: { email?: string | null } | null | undefined): string {
    return (user?.email ?? "").toLowerCase();
}
