/**
 * Birthday texts: who gets one, from which number, and the draft, by how close you are to the
 * person ("tier"). Each clergy member keeps their own tiers, templates and extra contacts in
 * `textPrefs/{their email}`. Pure logic; the page is tools/TextBirthdays.tsx.
 */
import type { Household, Person } from "./types";
import { age, isKid, live } from "./people";
import { birthisoDay } from "./metrics";
import { textablePhone } from "./texts";

export const PREFS_COLLECTION = "textPrefs";

/** 1 close, 2 casual, 3 distant (signed), 4 skip. */
export type BTier = 1 | 2 | 3 | 4;
export const TIER_NAMES: Record<BTier, string> = { 1: "Close", 2: "Casual", 3: "Distant, signed", 4: "Skip" };

/** Someone who isn't in the directory. Birthday is MM-DD, or YYYY-MM-DD with the year. */
export type Contact = { id: string; name: string; phone: string; birthday: string; label?: string };

export type Templates = { close: string; casual: string; distant: string; child: string };

export type Prefs = {
    tiers: Record<string, BTier>;
    templates: Templates;
    signature: string;
    /** HH:MM, when birthday texts go out on the day. */
    sendTime: string;
    contacts: Contact[];
};

/** Plain starting points; each person rewrites them in Settings. {first} and {signature} are filled in. */
export const DEFAULT_TEMPLATES: Templates = {
    close: "Happy birthday, {first}! May God bless you with a joyful year ahead.",
    casual: "Happy birthday, {first}! Wishing you a blessed year.",
    distant: "Happy birthday, {first}! Wishing you God's blessings in the year ahead. {signature}",
    child: "Happy birthday to {first}! Please wish them a blessed year from me. {signature}"
};

export function prefsOf(data: Partial<Prefs> | undefined, signature: string): Prefs {
    return {
        tiers: data?.tiers ?? {},
        templates: { ...DEFAULT_TEMPLATES, ...data?.templates },
        signature: data?.signature ?? signature,
        sendTime: data?.sendTime || "08:00",
        contacts: data?.contacts ?? []
    };
}

export const personKey = (hid: string, pid: string) => `p:${hid}:${pid}`;
export const contactKey = (id: string) => `c:${id}`;

/** Who a birthday text goes to. */
export type Recipient = { kind: "self" | "parent"; name: string; phone: string; personId: string; hid: string };

const first = (p: Person) => (p.nickname || p.first || "").trim();
const named = (p: Person) => [p.first, p.last].filter(Boolean).join(" ").trim();

/**
 * Children under 13 are wished through a parent (the head, else the spouse, with a phone). Teens
 * get the text themselves when they have a phone, otherwise a parent does. Adults need a phone.
 */
export function recipientFor(p: Person, h: Household, now: Date = new Date()): Recipient | null {
    const own = textablePhone(p.phone || "") ? p.phone! : "";
    const a = age(p.dob, now);
    const kid = isKid(p, now);
    if (own && !(kid && a !== null && a < 13)) return { kind: "self", name: named(p), phone: own, personId: p.id, hid: h.id };
    if (!kid) return null;
    const parents = (h.people || []).filter(x => live(x) && (x.relation === "head" || x.relation === "spouse") && textablePhone(x.phone || ""))
        .sort((x, y) => (x.relation === "head" ? 0 : 1) - (y.relation === "head" ? 0 : 1));
    const par = parents[0];
    return par ? { kind: "parent", name: named(par), phone: par.phone!, personId: par.id, hid: h.id } : null;
}

export type BirthdayItem = {
    key: string;
    /** The birthday person, as shown. */
    name: string;
    first: string;
    /** YYYY-MM-DD of the coming birthday. */
    date: string;
    turning: number | null;
    recipient: Recipient | null;
    /** For a child wished through a parent: the parent's key, whose tier it starts from. */
    parentKey?: string;
    label?: string;
};

const pad = (n: number) => String(n).padStart(2, "0");

/** The next date (today or later) for a month (0-based) and day. */
function nextDate(m: number, d: number, today: Date): Date {
    const base = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    let next = new Date(base.getFullYear(), m, d);
    if (next < base) next = new Date(base.getFullYear() + 1, m, d);
    return next;
}

/** Birthdays in the next `days` days, from the directory and your own contacts, soonest first. */
export function birthdayItems(households: Household[], contacts: Contact[], today: Date, days: number): BirthdayItem[] {
    const out: BirthdayItem[] = [];
    const add = (m: number, d: number, y: number | null, item: Omit<BirthdayItem, "date" | "turning">) => {
        const next = nextDate(m, d, today);
        const inDays = Math.round((next.getTime() - new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime()) / 86_400_000);
        if (inDays > days) return;
        out.push({ ...item, date: `${next.getFullYear()}-${pad(next.getMonth() + 1)}-${pad(next.getDate())}`, turning: y === null ? null : next.getFullYear() - y });
    };
    for (const h of households) {
        if (h.archived) continue;
        for (const p of h.people || []) {
            const b = live(p) ? birthisoDay(p) : null;
            if (!b) continue;
            const r = recipientFor(p, h, today);
            add(b.m, b.d, b.y, {
                key: personKey(h.id, p.id), name: named(p) || "Unnamed", first: first(p), recipient: r,
                parentKey: r?.kind === "parent" ? personKey(h.id, r.personId) : undefined
            });
        }
    }
    for (const c of contacts) {
        const m = c.birthday.match(/^(?:(\d{4})-)?(\d{2})-(\d{2})$/);
        if (!m) continue;
        const phone = textablePhone(c.phone) ? c.phone : "";
        add(Number(m[2]) - 1, Number(m[3]), m[1] ? Number(m[1]) : null, {
            key: contactKey(c.id), name: c.name, first: c.name.split(/\s+/)[0], label: c.label,
            recipient: phone ? { kind: "self", name: c.name, phone, personId: contactKey(c.id), hid: "" } : null
        });
    }
    return out.sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name));
}

/** The tier you set, else (for a child wished through a parent) the parent's tier. */
export const tierOf = (item: BirthdayItem, tiers: Record<string, BTier>): BTier | undefined =>
    tiers[item.key] ?? (item.parentKey ? tiers[item.parentKey] : undefined);

export function draftFor(item: BirthdayItem, tier: BTier, prefs: Prefs): string {
    const t = item.recipient?.kind === "parent" ? prefs.templates.child
        : tier === 1 ? prefs.templates.close : tier === 2 ? prefs.templates.casual : prefs.templates.distant;
    return t.replace(/\{first\}/g, item.first || item.name).replace(/\{signature\}/g, prefs.signature).replace(/[ \t]+$/gm, "").trim();
}

/** Same birthday text already queued: the birthday person and date, wherever it went. */
export const birthdayTextKey = (key: string, date: string) => `${key}|${date}`;

/** MM-DD or YYYY-MM-DD from "3/14", "3/14/1985", "03-14" or "1985-03-14"; "" if not a date. */
export function normBirthday(s: string): string {
    const t = (s || "").trim();
    let m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
    const ok = (y: number, mo: number, d: number) => { const x = new Date(y, mo - 1, d); return x.getMonth() === mo - 1 && x.getDate() === d; };
    if (m) return ok(+m[1], +m[2], +m[3]) ? `${m[1]}-${pad(+m[2])}-${pad(+m[3])}` : "";
    m = t.match(/^(\d{1,2})[/-](\d{1,2})(?:[/-](\d{4}))?$/);
    if (!m) return "";
    if (!ok(m[3] ? +m[3] : 2000, +m[1], +m[2])) return "";
    return (m[3] ? m[3] + "-" : "") + `${pad(+m[1])}-${pad(+m[2])}`;
}

