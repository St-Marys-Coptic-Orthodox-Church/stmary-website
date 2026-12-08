import { describe, expect, test } from "vitest";
import { CONTENT, prepare, SETTINGS, THEME } from "./fields.js";

describe("checking fields before a write", () => {
    test("a new announcement needs its required fields, and dates become noon UTC", () => {
        const out = prepare(CONTENT.announcements, { title: "Feast of the Nativity", date: "2027-01-07" }, true);
        expect(out.title).toBe("Feast of the Nativity");
        expect((out.date as Date).toISOString()).toBe("2027-01-07T12:00:00.000Z");
        expect(() => prepare(CONTENT.announcements, { title: "No date" }, true)).toThrow(/date is required/);
    });

    test("updates check only the fields given, and null clears an optional one", () => {
        expect(prepare(CONTENT.events, { location: null }, false)).toEqual({ location: null });
        expect(() => prepare(CONTENT.events, { title: null }, false)).toThrow(/required/);
    });

    test("unknown fields, image fields, bad values and long text are refused with a reason", () => {
        expect(() => prepare(CONTENT.events, { image: "https://x/y.png" }, false)).toThrow(/isn't a field/);
        expect(() => prepare(CONTENT.sermons, { language: "French" }, false)).toThrow(/English, Arabic/);
        expect(() => prepare(CONTENT.sermons, { videoUrl: "http://insecure" }, false)).toThrow(/https/);
        expect(() => prepare(CONTENT.pages, { title: "x".repeat(201) }, false)).toThrow(/limit is 200/);
        expect(() => prepare(CONTENT.staff, { order: 1.5 }, false)).toThrow(/whole number/);
        expect(() => prepare(CONTENT.services, {}, false)).toThrow(/No fields/);
    });

    test("settings and theme formats match the Firestore rules", () => {
        expect(() => prepare(SETTINGS, { zeffyFormUrl: "https://evil.example/x" }, false)).toThrow(/Zeffy/);
        expect(prepare(SETTINGS, { zeffyFormUrl: "https://www.zeffy.com/embed/donation-form/donate-1027" }, false)).toBeTruthy();
        expect(() => prepare(THEME, { accentColor: "red" }, false)).toThrow(/hex color/);
        expect(prepare(THEME, { accentColor: "" }, false)).toEqual({ accentColor: "" });
    });
});
