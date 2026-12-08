// Month math for the events calendar. Months are "YYYY-MM" and days
// "YYYY-MM-DD", both in church (Chicago) time.

const MONTH = /^(\d{4})-(0[1-9]|1[0-2])$/;

// The Chicago calendar day an instant falls on.
export function churchDay(iso: string): string {
  return new Date(iso).toLocaleDateString("en-CA", { timeZone: "America/Chicago" });
}

// The month to show: ?month=YYYY-MM if valid, else the current month.
export function readMonth(param: unknown, now = new Date()): string {
  return typeof param === "string" && MONTH.test(param) ? param : churchDay(now.toISOString()).slice(0, 7);
}

export function shiftMonth(month: string, by: number): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + by, 1));
  return d.toISOString().slice(0, 7);
}

export function monthLabel(month: string, style: "long" | "short" = "long"): string {
  return new Date(`${month}-01T12:00:00Z`).toLocaleDateString("en-US", {
    month: style,
    ...(style === "long" ? { year: "numeric" } : {}),
    timeZone: "UTC",
  });
}

// Weeks (Sunday first) covering the month; days outside it are null.
export function monthGrid(month: string): (string | null)[][] {
  const [y, m] = month.split("-").map(Number);
  const first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const cells: (string | null)[] = Array(first).fill(null);
  for (let d = 1; d <= days; d++) cells.push(`${month}-${String(d).padStart(2, "0")}`);
  while (cells.length % 7) cells.push(null);
  return Array.from({ length: cells.length / 7 }, (_, i) => cells.slice(i * 7, i * 7 + 7));
}
