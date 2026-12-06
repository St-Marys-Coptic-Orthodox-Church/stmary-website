// The server runs in UTC, so time zones are explicit here.
// Date-only fields (sermons, articles, albums) are stored at midnight and shown
// in UTC so they never slip a day. Event times are shown in Chicago time.
const CHURCH_TIME_ZONE = "America/Chicago";

export function formatDate(iso: string, style: "long" | "short" | "month" = "long") {
  const options: Intl.DateTimeFormatOptions =
    style === "month"
      ? { month: "long", year: "numeric" }
      : style === "short"
        ? { month: "short", day: "numeric", year: "numeric" }
        : { month: "long", day: "numeric", year: "numeric" };
  return new Date(iso).toLocaleDateString("en-US", { ...options, timeZone: "UTC" });
}

export function eventParts(iso: string) {
  const d = new Date(iso);
  const part = (o: Intl.DateTimeFormatOptions) => d.toLocaleString("en-US", { ...o, timeZone: CHURCH_TIME_ZONE });
  return {
    month: part({ month: "short" }),
    day: part({ day: "numeric" }),
    weekday: part({ weekday: "long" }),
    full: part({ weekday: "long", month: "long", day: "numeric", year: "numeric" }),
    time: part({ hour: "numeric", minute: "2-digit" }),
  };
}

// Props for a block of text that may be Arabic, so it reads right to left.
export function textDirection(text?: string | null) {
  return /[؀-ۿ]/.test(text ?? "") ? ({ lang: "ar", dir: "rtl" } as const) : {};
}
