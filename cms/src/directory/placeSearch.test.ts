import { describe, expect, test } from "vitest";
import type { Household } from "./types";
import { closestTo } from "./geo";
import { cleanPlace, findPlace, mapAddress, townGuess, townIn, zipIn } from "./placeSearch";

// Made-up families only.
const fam = (id: string, extra: Partial<Household> = {}): Household =>
    ({ id, people: [{ id: id + "p", first: "Test", last: id }], ...extra });

describe("reading a typed place", () => {
    test("finds a ZIP code, with or without the +4", () => {
        expect(zipIn("60067")).toBe("60067");
        expect(zipIn("1 Oak St, Palatine, IL 60067-1234")).toBe("60067");
        expect(zipIn("Palatine")).toBeNull();
    });
    test("finds a known town inside an address, longest name first", () => {
        expect(townIn("123 Main St, Palatine, IL")).toBe("palatine");
        expect(townIn("Lake Zurich")).toBe("lake zurich");
        expect(townIn("South Barrington")).toBe("south barrington");
        expect(townIn("Nowhereville")).toBeNull();
    });
    test("guesses the town of an unknown place", () => {
        expect(townGuess("45 Pine Rd, Exampletown, IL 60000")).toBe("exampletown");
        expect(cleanPlace("  Oak-Park,  IL ")).toBe("oak park il");
    });
});

describe("findPlace", () => {
    test("a ZIP code is placed at its center", () => {
        expect(findPlace("60067", [])).toMatchObject({ kind: "zip", label: "ZIP code 60067" });
    });
    test("a known town, or an address in it, is placed at the town", () => {
        const a = findPlace("Palatine", []);
        const b = findPlace("123 Main St, Palatine, IL", []);
        expect(a).toMatchObject({ kind: "city", label: "Palatine" });
        expect(b).toMatchObject({ kind: "city", lat: a!.lat, lng: a!.lng });
    });
    test("another town is placed from listed families there, never unlisted ones", () => {
        const families = [
            fam("a", { city: "Exampletown", lat: 42.0, lng: -88.0 }),
            fam("b", { city: "exampletown", lat: 42.2, lng: -88.2 }),
            fam("hidden", { city: "Exampletown", lat: 45, lng: -80, unlisted: true })
        ];
        const hit = findPlace("9 Elm St, Exampletown, IL", families)!;
        expect(hit.kind).toBe("families");
        expect(hit.lat).toBeCloseTo(42.1, 5);
        expect(hit.lng).toBeCloseTo(-88.1, 5);
    });
    test("nothing typed, or a place that can't be found, gives null", () => {
        expect(findPlace("   ", [])).toBeNull();
        expect(findPlace("Nowhereville", [])).toBeNull();
        expect(findPlace("00000", [])).toBeNull();
    });
});

describe("closestTo", () => {
    const at = { lat: 42.0, lng: -88.0 };
    const families = [
        fam("far", { lat: 42.3, lng: -88.0 }),
        fam("near", { lat: 42.01, lng: -88.0 }),
        fam("mid", { lat: 42.1, lng: -88.0 }),
        fam("ziponly", { zip: "60067" }),
        fam("nowhere", {}),
        fam("archived", { lat: 42.001, lng: -88.0, archived: true }),
        fam("gone", { lat: 42.001, lng: -88.0, people: [{ id: "g", first: "Test", last: "Gone", status: "reposed" }] })
    ];
    test("nearest first, limited, leaving out archived and reposed-only families", () => {
        const r = closestTo(at, families, 3);
        expect(r.near.map(x => x.h.id)).toEqual(["near", "mid", "ziponly"]);
        expect(r.near[2].approx).toBe(true);
        expect(r.near[0].approx).toBe(false);
        expect(r.missing).toBe(1);
    });
    test("all of them when the limit is larger", () => {
        expect(closestTo(at, families, 10).near.map(x => x.h.id)).toEqual(["near", "mid", "ziponly", "far"]);
    });
});

describe("mapAddress", () => {
    test("an unlisted family's address is withheld", () => {
        expect(mapAddress(fam("u", { street: "1 Oak St", city: "Palatine", state: "IL", zip: "60067", unlisted: true })))
            .toBe("Address withheld");
    });
    test("a listed family's address is shown as before", () => {
        expect(mapAddress(fam("l", { street: "1 Oak St", city: "Palatine", state: "IL", zip: "60067" })))
            .toBe("1 Oak St Palatine, IL 60067");
        expect(mapAddress(fam("n"), "No street address")).toBe("No street address");
    });
});
