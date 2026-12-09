/**
 * The text queue: scheduled texts that a clergy member sends from their own number, by tapping
 * a link on their phone or through a sender device (a Mac with Messages, for example) that
 * checks the queue. Pure logic only, so it can be tested; the page is tools/TextsView.tsx.
 *
 * Each text belongs to one person (`owner`, their email). The Firestore rules let only that
 * person read or change it, so each clergy member has a queue of their own.
 */
import { normDate, parseCSV } from "./csv";
import { fmtPhone, phoneDigits } from "./people";

export const TEXTS_COLLECTION = "textQueue";

/** A text more than this many hours past its time isn't sent until someone approves it. */
export const LATE_HOURS = 4;
/** A claimed text with no report after this long is "stuck": it may or may not have gone out. */
export const STUCK_MINUTES = 30;
/** Imported texts with a date but no time go out at this time. */
export const DEFAULT_SEND_TIME = "08:00";

export type TextStatus = "scheduled" | "claimed" | "sent" | "failed" | "cancelled";
export type TextSource = "manual" | "import" | "birthday";

/** One text, as the CMS works with it (Firestore's timestamps turned into Dates). */
export type Text = {
    id: string;
    owner: string;
    toName?: string;
    phone: string;
    body: string;
    sendAt: Date;
    status: TextStatus;
    source?: TextSource;
    hid?: string;
    personId?: string;
    note?: string;
    /** Someone approved sending it after the late limit. */
    lateOk?: boolean;
    claimedAt?: Date | null;
    sentAt?: Date | null;
    error?: string;
    attempts?: number;
    /** For a birthday text: birthdayTextKey(person, date), so it's never queued twice. */
    about?: string;
};

/**
 * Where a text stands right now. Only "due" texts may be sent by a device.
 * - late: past its time by more than LATE_HOURS, waiting for approval
 * - sending: claimed by a device, waiting for its report
 * - stuck: claimed more than STUCK_MINUTES ago with no report. Never put back in the queue on
 *   its own: the device may have sent it, and a second copy would reach the person twice.
 */
export type TextState = "upcoming" | "due" | "late" | "sending" | "stuck" | "failed" | "sent" | "cancelled";

export function textState(t: Pick<Text, "status" | "sendAt" | "lateOk" | "claimedAt">, now: Date = new Date()): TextState {
    if (t.status === "sent" || t.status === "failed" || t.status === "cancelled") return t.status;
    if (t.status === "claimed") {
        const at = t.claimedAt?.getTime() ?? 0;
        return now.getTime() - at > STUCK_MINUTES * 60_000 ? "stuck" : "sending";
    }
    const past = now.getTime() - t.sendAt.getTime();
    if (past < 0) return "upcoming";
    return past > LATE_HOURS * 3_600_000 && !t.lateOk ? "late" : "due";
}

/** The page's tabs, and which states each one shows. */
export const TEXT_TABS = [
    ["attention", "Needs attention", ["late", "stuck", "failed"]],
    ["upcoming", "Upcoming", ["due", "sending", "upcoming"]],
    ["sent", "Sent", ["sent"]],
    ["cancelled", "Cancelled", ["cancelled"]]
] as const satisfies readonly (readonly [string, string, readonly TextState[]])[];
export type TextTab = typeof TEXT_TABS[number][0];

/** "sms:" link that opens the phone's messaging app with the text filled in. */
export function smsHref(phone: string, body: string): string {
    return "sms:" + phoneDigits(phone) + "?&body=" + encodeURIComponent(body);
}

/** A phone number a text can go to: ten digits after taking off a leading 1. */
export const textablePhone = (phone: string) => phoneDigits(phone).length === 10;

/** "08:30" from "8:30", "08:30", "8:30 am" or "8:30 PM"; "" if it isn't a time. */
export function normTime(s: string): string {
    const m = (s || "").trim().toLowerCase().match(/^(\d{1,2}):(\d{2})\s*(am|pm)?$/);
    if (!m) return "";
    let h = Number(m[1]);
    const min = Number(m[2]);
    if (m[3]) {
        if (h < 1 || h > 12) return "";
        h = h % 12 + (m[3] === "pm" ? 12 : 0);
    }
    if (h > 23 || min > 59) return "";
    return String(h).padStart(2, "0") + ":" + m[2];
}

/**
 * A date and time read in the computer's own time zone.
 * shortcut: assumes the CMS is used in the parish's time zone (Chicago); store a zone per owner if clergy elsewhere use it.
 */
export const localDate = (day: string, time: string) => new Date(`${day}T${time}:00`);

/** Same person, same moment, same words: the same text. Used to skip repeats on import. */
export const textKey = (t: Pick<Text, "phone" | "sendAt" | "body">) =>
    phoneDigits(t.phone) + "|" + t.sendAt.getTime() + "|" + t.body.trim();

export type NewText = Pick<Text, "toName" | "phone" | "body" | "sendAt">;

export const TEXT_CSV_HEAD = ["Name", "Phone", "Date", "Time", "Message"];

/**
 * Texts from a CSV with a header row: Name, Phone, Date, Time (optional) and Message, in any
 * order and any case. Rows already in `existing` (by textKey) are skipped, not repeated.
 */
export function parseTextCsv(text: string, existing: Set<string> = new Set(), defaultTime = DEFAULT_SEND_TIME):
    { texts: NewText[]; errors: string[]; skipped: number } {
    const rows = parseCSV(text).filter(r => r.some(c => c.trim()));
    if (!rows.length) return { texts: [], errors: ["The file is empty."], skipped: 0 };
    const head = rows[0].map(h => h.trim().toLowerCase());
    const col = (name: string) => head.indexOf(name);
    const [ni, pi, di, ti, mi] = ["name", "phone", "date", "time", "message"].map(col);
    if (pi < 0 || di < 0 || mi < 0) return { texts: [], errors: ["The first row must name the columns Phone, Date and Message (Name and Time are optional)."], skipped: 0 };

    const texts: NewText[] = [];
    const errors: string[] = [];
    const seen = new Set(existing);
    let skipped = 0;
    rows.slice(1).forEach((r, i) => {
        const line = i + 2;
        const cell = (k: number) => (k >= 0 ? (r[k] ?? "").trim() : "");
        const toName = cell(ni), phone = cell(pi), body = cell(mi), day = normDate(cell(di));
        const time = cell(ti) ? normTime(cell(ti)) : defaultTime;
        if (toName.length > 200) return errors.push(`Row ${line}: the name is over 200 characters.`);
        if (!textablePhone(phone)) return errors.push(`Row ${line}: "${phone}" isn't a 10-digit phone number.`);
        if (!day) return errors.push(`Row ${line}: "${cell(di)}" isn't a date (use 2026-12-25 or 12/25/2026).`);
        if (!time) return errors.push(`Row ${line}: "${cell(ti)}" isn't a time (use 8:30 or 8:30 PM).`);
        if (!body) return errors.push(`Row ${line}: the message is empty.`);
        if (body.length > 2000) return errors.push(`Row ${line}: the message is over 2,000 characters.`);
        const t: NewText = { toName, phone: fmtPhone(phone), body, sendAt: localDate(day, time) };
        const key = textKey(t);
        if (seen.has(key)) { skipped++; return; }
        seen.add(key);
        texts.push(t);
    });
    return { texts, errors, skipped };
}
