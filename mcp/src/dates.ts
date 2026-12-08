// Dates the way the website reads them (lib/format.ts): date-only fields are shown as UTC
// dates, so they're stored at noon UTC and never slip a day; event times are Chicago time.

const ZONE = "America/Chicago";
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const LOCAL_DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/;

/** Chicago's UTC offset in minutes at a given moment (e.g. -360 in winter). */
function chicagoOffset(at: Date): number {
    const name = new Intl.DateTimeFormat("en-US", { timeZone: ZONE, timeZoneName: "longOffset" })
        .formatToParts(at).find(p => p.type === "timeZoneName")?.value ?? "GMT";
    const m = name.match(/GMT([+-])(\d{2}):(\d{2})/);
    return m ? (m[1] === "-" ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3])) : 0;
}

/** A wall-clock time in Chicago ("2026-12-25T10:00" or "2026-12-25" for midnight) as a Date. */
function fromChicago(local: string): Date {
    const asUtc = new Date((DATE_ONLY.test(local) ? local + "T00:00:00" : local) + "Z");
    // The offset can differ either side of a DST change; settle it with a second pass.
    let at = new Date(asUtc.getTime() - chicagoOffset(asUtc) * 60000);
    at = new Date(asUtc.getTime() - chicagoOffset(at) * 60000);
    return at;
}

function invalid(value: string): never {
    throw new Error(`"${value}" isn't a date. Use YYYY-MM-DD, or YYYY-MM-DDTHH:MM for a time.`);
}

/** A date-only field (announcement, article, sermon, album): YYYY-MM-DD at noon UTC. */
export function toDay(value: string): Date {
    const day = value.slice(0, 10);
    if (!DATE_ONLY.test(day)) invalid(value);
    const d = new Date(day + "T12:00:00Z");
    if (isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== day) invalid(value);
    return d;
}

/** An event time: Chicago local time unless it carries its own offset or Z. */
export function toEventTime(value: string): Date {
    if (DATE_ONLY.test(value) || LOCAL_DATE_TIME.test(value)) {
        const d = fromChicago(value);
        if (isNaN(d.getTime())) invalid(value);
        return d;
    }
    const d = new Date(value);
    if (isNaN(d.getTime()) || !/T/.test(value)) invalid(value);
    return d;
}
