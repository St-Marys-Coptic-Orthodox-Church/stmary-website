import type { Household, Person } from "./types";

// Small helpers shared by the directory's collections. They follow the old
// directory app, so data written here looks the same as data it wrote.

/** A short random id, the same style the old app used for people and visits. */
export function uid(): string {
    return Math.random().toString(36).slice(2, 9) + Date.now().toString(36);
}

export const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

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
