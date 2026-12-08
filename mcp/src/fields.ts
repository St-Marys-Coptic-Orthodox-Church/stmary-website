import { toDay, toEventTime } from "./dates.js";

// What the tools may write, per collection, mirroring firestore.rules (isValid*) and the CMS
// collections (cms/src/collections). Firestore's rules still enforce everything, since writes
// go in as the signed-in admin; these checks exist to give the AI a clear message about which
// field is wrong. Image fields are left out: uploads aren't supported, and the CMS's
// storage cleanup wouldn't run.

type Field =
    | { type: "text"; max: number; required?: boolean; email?: boolean; pattern?: RegExp; hint?: string }
    | { type: "url" }
    | { type: "day"; required?: boolean }
    | { type: "eventTime"; required?: boolean }
    | { type: "bool" }
    | { type: "order" }
    | { type: "enum"; values: readonly string[]; required?: boolean };

const text = (max: number, required = false): Field => ({ type: "text", max, required });
const LANGUAGES = ["English", "Arabic"] as const;
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;

export const CONTENT: Record<string, Record<string, Field>> = {
    announcements: { title: text(200, true), date: { type: "day", required: true }, language: { type: "enum", values: LANGUAGES }, body: text(50000) },
    events: {
        title: text(200, true), startDate: { type: "eventTime", required: true }, endDate: { type: "eventTime" },
        location: text(200), isRecurring: { type: "bool" }, recurringPattern: text(200), body: text(10000)
    },
    sermons: {
        title: text(200, true), date: { type: "day", required: true }, speaker: text(200), language: { type: "enum", values: LANGUAGES },
        audioUrl: { type: "url" }, videoUrl: { type: "url" }, body: text(10000)
    },
    articles: {
        title: text(200, true), date: { type: "day", required: true }, author: text(200), language: { type: "enum", values: LANGUAGES },
        excerpt: text(1000), body: text(200000), pdfUrl: { type: "url" }
    },
    pages: { title: text(200, true), description: text(500), body: text(200000) },
    staff: {
        name: text(200, true), title: text(200, true), type: { type: "enum", values: ["Clergy", "Deacon", "Staff", "Community"] },
        email: { type: "text", max: 200, email: true }, phone: text(50), body: text(10000), order: { type: "order" }
    },
    gallery: { title: text(200, true), date: { type: "day" }, description: text(5000) },
    services: {
        name: text(200, true), day: { type: "enum", values: DAYS, required: true }, startTime: text(20, true),
        endTime: text(20), order: { type: "order" }
    }
};

const url: Field = { type: "url" };

/** The one Site Settings document (settings/site). */
export const SETTINGS: Record<string, Field> = {
    address: text(300), phone: text(50), email: { type: "text", max: 200, email: true },
    zeffyFormUrl: { type: "text", max: 2000, pattern: /^https:\/\/www\.zeffy\.com\/[A-Za-z0-9/_-]+$/, hint: "a Zeffy form address like https://www.zeffy.com/embed/donation-form/donate-1027" },
    donateUrl: url, announcementsUrl: url, announcementsArchiveUrl: url, virtualMeetingsUrl: url, sundaySchoolUrl: url,
    venueRequestUrl: url, prayerRequestUrl: url, commemorationUrl: url, priestVisitationUrl: url, askQuestionUrl: url,
    suggestionUrl: url, stMaryStreamUrl: url, archangelStreamUrl: url, stMaryChannelId: text(100), archangelPlaylistId: text(100)
};

/** The Theme draft (theme/draft). */
export const THEME: Record<string, Field> = {
    accentColor: { type: "text", max: 7, pattern: /^(#[0-9a-fA-F]{6})?$/, hint: "a hex color like #7b2d2d, or empty for the default" },
    surface: { type: "enum", values: ["warm", "white", "stone"] },
    headingFont: { type: "enum", values: ["newsreader", "lora", "garamond", "plex"] },
    bodyFont: { type: "enum", values: ["plex", "source-sans", "noto-sans"] },
    textSize: { type: "enum", values: ["normal", "large"] }
};

/** The Site Text draft (siteText/draft). Blank means the website's default wording. */
export const SITE_TEXT: Record<string, Field> = {
    heroLocation: text(200), heroTitle: text(200), heroIntro: text(600), visitTitle: text(200), visitText: text(600),
    historyText: text(5000), sermonsSubtitle: text(200), articlesSubtitle: text(200), eventsSubtitle: text(200),
    gallerySubtitle: text(200), clergySubtitle: text(200), aboutSubtitle: text(200), contactSubtitle: text(200), donateSubtitle: text(200)
};

const EMAIL = /^[^\s@,;]+@[^\s@,;]+\.[a-z]{2,}$/i;

function check(name: string, f: Field, v: unknown): unknown {
    // null clears an optional field; required ones can't be cleared.
    if (v === null) {
        if ("required" in f && f.required) throw new Error(`${name} is required and can't be cleared`);
        return null;
    }
    switch (f.type) {
        case "text": {
            if (typeof v !== "string") throw new Error(`${name} must be text`);
            if (f.required && !v.trim()) throw new Error(`${name} can't be empty`);
            if (v.length > f.max) throw new Error(`${name} is ${v.length} characters; the limit is ${f.max}`);
            if (f.email && v && !EMAIL.test(v)) throw new Error(`${name} must be an email address`);
            if (f.pattern && v && !f.pattern.test(v)) throw new Error(`${name} must be ${f.hint ?? "in the right format"}`);
            return v;
        }
        case "url":
            if (typeof v !== "string") throw new Error(`${name} must be a link`);
            if (v && !(v.length <= 2000 && (/^https:\/\//.test(v) || /^\/[^/]/.test(v)))) {
                throw new Error(`${name} must start with https:// (or be a site path like /about)`);
            }
            return v;
        case "day":
            if (typeof v !== "string") throw new Error(`${name} must be a date like 2026-12-25`);
            return toDay(v);
        case "eventTime":
            if (typeof v !== "string") throw new Error(`${name} must be a date and time like 2026-12-25T10:00 (Chicago time)`);
            return toEventTime(v);
        case "bool":
            if (typeof v !== "boolean") throw new Error(`${name} must be true or false`);
            return v;
        case "order":
            if (typeof v !== "number" || !Number.isInteger(v) || v < 0 || v > 10000) throw new Error(`${name} must be a whole number from 0 to 10000`);
            return v;
        case "enum":
            if (typeof v !== "string" || !f.values.includes(v)) throw new Error(`${name} must be one of: ${f.values.join(", ")}`);
            return v;
    }
}

/**
 * Check and convert fields for a write. For a new item, every required field must be there;
 * for an update, only the fields given are checked (and only those are written).
 */
export function prepare(spec: Record<string, Field>, input: Record<string, unknown>, isNew: boolean): Record<string, unknown> {
    const errors: string[] = [];
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(input)) {
        const f = spec[k];
        if (!f) {
            errors.push(`${k} isn't a field here (fields: ${Object.keys(spec).join(", ")})`);
            continue;
        }
        try {
            out[k] = check(k, f, v);
        } catch (e) {
            errors.push((e as Error).message);
        }
    }
    if (isNew) {
        for (const [k, f] of Object.entries(spec)) {
            if ("required" in f && f.required && !(k in input)) errors.push(`${k} is required`);
        }
    }
    if (!Object.keys(input).length) errors.push("No fields given");
    if (errors.length) throw new Error(errors.join("; "));
    return out;
}

/** A short description of the fields, for tool descriptions and error messages. */
export function describe(spec: Record<string, Field>): string {
    return Object.entries(spec).map(([k, f]) => {
        const req = "required" in f && f.required ? " (required)" : "";
        switch (f.type) {
            case "text": return `${k}: text up to ${f.max}${req}`;
            case "url": return `${k}: https link`;
            case "day": return `${k}: date YYYY-MM-DD${req}`;
            case "eventTime": return `${k}: Chicago date-time YYYY-MM-DDTHH:MM${req}`;
            case "bool": return `${k}: true/false`;
            case "order": return `${k}: whole number 0-10000`;
            case "enum": return `${k}: one of ${f.values.join("/")}${req}`;
        }
    }).join("; ");
}
