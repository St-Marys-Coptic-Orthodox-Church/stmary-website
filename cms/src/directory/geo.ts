/**
 * Distances and map positions, ported from the old directory app.
 */
import type { Household } from "./types";
import { ZIPC } from "./zipc";
import { live, norm } from "./people";

type LatLng = { lat?: number | string | null; lng?: number | string | null };

const hasCoord = (v: unknown) => v !== null && v !== undefined && v !== "" && !isNaN(Number(v));

/** Straight-line distance in miles between two points, or null if either has no coordinates. */
export function miles(a: LatLng, b: LatLng): number | null {
    if (a.lat == null || a.lng == null || b.lat == null || b.lng == null || a.lat === "" || b.lat === "") return null;
    const R = 3958.8, r = (x: number) => x * Math.PI / 180;
    const aLat = Number(a.lat), aLng = Number(a.lng), bLat = Number(b.lat), bLng = Number(b.lng);
    const dLa = r(bLat - aLat), dLo = r(bLng - aLng);
    const x = Math.sin(dLa / 2) ** 2 + Math.cos(r(aLat)) * Math.cos(r(bLat)) * Math.sin(dLo / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(x));
}

/** The approximate center of a ZIP code, or null if it isn't in the table. */
export function zipCenter(zip: unknown): [number, number] | null {
    return ZIPC[String(zip ?? "").trim().slice(0, 5)] || null;
}

/**
 * Coordinates for a family: the ones given if there are any, else the ZIP code's
 * center (marked geoPrecision "zip"), else nulls. Same as the old app's zipLL.
 */
export function zipLL(zip: unknown, lat?: unknown, lng?: unknown):
    { lat: number | null; lng: number | null; geoPrecision?: string } {
    if (hasCoord(lat) && hasCoord(lng)) return { lat: Number(lat), lng: Number(lng) };
    const z = zipCenter(zip);
    return z ? { lat: z[0], lng: z[1], geoPrecision: "zip" } : { lat: null, lng: null };
}

/** Whether a family has its own coordinates saved. */
export const hasLocation = (h: LatLng) => hasCoord(h.lat) && hasCoord(h.lng);

type Pinned = Partial<Pick<Household, "street" | "zip" | "lat" | "lng" | "geoPrecision">>;

/**
 * The map pin to save along with a family's address. When the street or ZIP changed, the old
 * pin is wrong, so it moves to the ZIP code's center (or is cleared for a ZIP we don't know).
 * A pin typed in by hand in the same save is kept. Returns {} when the pin stays as it is.
 */
export function repin(now: Pinned, was?: Pinned): Pinned {
    const typed = !!was && ((now.lat ?? null) !== (was.lat ?? null) || (now.lng ?? null) !== (was.lng ?? null));
    const moved = !!was && (norm(now.zip) !== norm(was.zip) || norm(now.street) !== norm(was.street));
    if (typed || (hasLocation(now) && !moved)) return {};
    const ll = zipLL(now.zip);
    return { lat: ll.lat, lng: ll.lng, geoPrecision: ll.geoPrecision || "" };
}

/**
 * Where to put a family on the map: its saved coordinates, or its ZIP code's
 * center when none are saved. `approx` is true for ZIP-only positions.
 */
export function placeOf(h: Household): { lat: number; lng: number; approx: boolean; saved: boolean } | null {
    if (hasLocation(h)) return { lat: Number(h.lat), lng: Number(h.lng), approx: h.geoPrecision === "zip", saved: true };
    const z = zipCenter(h.zip);
    return z ? { lat: z[0], lng: z[1], approx: true, saved: false } : null;
}

/** A household with missing coordinates filled from its ZIP code, as `placeOf` would show it. */
export function withPlace(h: Household): Household {
    if (hasLocation(h)) return h;
    const z = zipCenter(h.zip);
    return z ? { ...h, lat: z[0], lng: z[1], geoPrecision: "zip" } : h;
}

/** Families shown on the map and in Nearby: not archived, with someone still living there. */
export const onMap = (h: Household) => !h.archived && (h.people || []).some(live);

/**
 * Families within `within` miles of `center`, nearest first, and how many had
 * no position. Like the old app, archived families and families with no living
 * members are left out unless `include` says otherwise.
 */
export function nearby(center: Household, households: Household[], within: number, include: (h: Household) => boolean = onMap):
    { near: { h: Household; d: number }[]; missing: number } {
    const c = withPlace(center);
    const near: { h: Household; d: number }[] = [];
    let missing = 0;
    for (const h of households) {
        if (h.id === center.id || !include(h)) continue;
        const d = miles(c, withPlace(h));
        if (d === null) { missing++; continue; }
        if (d <= within) near.push({ h, d });
    }
    near.sort((a, b) => a.d - b.d);
    return { near, missing };
}

/**
 * The families closest to a point (such as a typed address or city), nearest
 * first, up to `limit`, and how many families had no position. Archived
 * families and families with no living members are left out, as in `nearby`.
 */
export function closestTo(at: { lat: number; lng: number }, households: Household[], limit = 15,
    include: (h: Household) => boolean = onMap): { near: { h: Household; d: number; approx: boolean }[]; missing: number } {
    const near: { h: Household; d: number; approx: boolean }[] = [];
    let missing = 0;
    for (const h of households) {
        if (!include(h)) continue;
        const p = placeOf(h);
        const d = p ? miles(at, p) : null;
        if (!p || d === null) { missing++; continue; }
        near.push({ h, d, approx: p.approx });
    }
    near.sort((a, b) => a.d - b.d);
    return { near: near.slice(0, Math.max(0, limit)), missing };
}
