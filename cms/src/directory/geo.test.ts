import { describe, expect, test } from "vitest";
import type { Household } from "./types";
import { hasLocation, miles, nearby, placeOf, repin, withPlace, zipCenter, zipLL } from "./geo";

// Made-up families. ZIP centers come from the public table in zipc.ts.
const fam = (id: string, extra: Partial<Household> = {}): Household =>
    ({ id, people: [{ id: id + "p", first: "Test", last: id }], ...extra });

describe("miles", () => {
    test("one degree of latitude is about 69 miles", () => {
        expect(miles({ lat: 41, lng: -88 }, { lat: 42, lng: -88 })!).toBeCloseTo(69.09, 1);
    });
    test("zero for the same point, null without coordinates", () => {
        expect(miles({ lat: 41.9, lng: -88 }, { lat: 41.9, lng: -88 })).toBe(0);
        expect(miles({ lat: null, lng: -88 }, { lat: 41.9, lng: -88 })).toBeNull();
        expect(miles({ lat: "", lng: -88 }, { lat: 41.9, lng: -88 })).toBeNull();
    });
});

describe("moving the pin with the address", () => {
    const was = { street: "1 Oak St", zip: "60067", lat: 42.1, lng: -88.03, geoPrecision: "" };

    test("a new street or ZIP moves it to the ZIP's center; an unknown ZIP clears it", () => {
        expect(repin({ ...was, zip: "60108" }, was)).toEqual({ lat: 41.948, lng: -88.078, geoPrecision: "zip" });
        expect(repin({ ...was, street: "2 Elm St", zip: "60108" }, was)).toMatchObject({ geoPrecision: "zip" });
        expect(repin({ ...was, zip: "00000" }, was)).toEqual({ lat: null, lng: null, geoPrecision: "" });
    });
    test("it stays when the address didn't really change, or when it was typed in by hand", () => {
        expect(repin({ ...was, street: "1 OAK ST." }, was)).toEqual({});
        expect(repin({ ...was, zip: "60108", lat: 41.9, lng: -88 }, was)).toEqual({});
    });
    test("a new family without a pin gets its ZIP's center", () => {
        expect(repin({ zip: "60108" })).toMatchObject({ lat: 41.948, geoPrecision: "zip" });
    });
});

describe("ZIP fallback", () => {
    test("ZIP centers use the first five digits", () => {
        expect(zipCenter("60108-1234")).toEqual([41.948, -88.078]);
        expect(zipCenter("00000")).toBeNull();
        expect(zipCenter(undefined)).toBeNull();
    });

    test("zipLL keeps given coordinates, else uses the ZIP", () => {
        expect(zipLL("60108", "41.5", "-88.5")).toEqual({ lat: 41.5, lng: -88.5 });
        expect(zipLL("60108", "", "")).toEqual({ lat: 41.948, lng: -88.078, geoPrecision: "zip" });
        expect(zipLL("00000")).toEqual({ lat: null, lng: null });
    });

    test("placeOf marks ZIP-only positions as approximate", () => {
        expect(placeOf(fam("a", { lat: 41.9, lng: -88.1 }))).toEqual({ lat: 41.9, lng: -88.1, approx: false, saved: true });
        expect(placeOf(fam("b", { zip: "60137" }))).toEqual({ lat: 41.866, lng: -88.065, approx: true, saved: false });
        expect(placeOf(fam("c"))).toBeNull();
        expect(hasLocation({ lat: null, lng: null })).toBe(false);
        expect(withPlace(fam("d", { zip: "60139" })).geoPrecision).toBe("zip");
    });
});

describe("nearby", () => {
    const center = fam("center", { lat: 41.948, lng: -88.078 });
    const near = fam("near", { zip: "60139" }); // about 2 miles, placed by ZIP
    const far = fam("far", { lat: 42.5, lng: -88.078 }); // about 38 miles
    const noPlace = fam("nowhere");
    const archived = fam("archived", { zip: "60108", archived: true });
    const allGone = { ...fam("gone", { zip: "60108" }), people: [{ id: "x", status: "reposed" as const }] };

    test("nearest first, within the distance, counting families with no position", () => {
        const r = nearby(center, [center, far, near, noPlace], 40);
        expect(r.near.map(x => x.h.id)).toEqual(["near", "far"]);
        expect(r.near[0].d).toBeLessThan(3);
        expect(r.missing).toBe(1);
        expect(nearby(center, [far, near], 5).near.map(x => x.h.id)).toEqual(["near"]);
    });

    test("leaves out archived families and families with nobody living", () => {
        const r = nearby(center, [archived, allGone, near], 10);
        expect(r.near.map(x => x.h.id)).toEqual(["near"]);
        expect(r.missing).toBe(0);
    });

    test("the center can be placed by ZIP too", () => {
        expect(nearby(fam("z", { zip: "60108" }), [near], 5).near).toHaveLength(1);
    });
});
