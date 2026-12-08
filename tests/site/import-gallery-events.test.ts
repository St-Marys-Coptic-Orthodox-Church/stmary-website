import { describe, expect, test } from "vitest";
import { chicagoTime, toEvent } from "../../scripts/archive/import-gallery-events.mjs";

describe("chicagoTime", () => {
  test("reads old-site times as Chicago wall-clock, across daylight saving", () => {
    expect(chicagoTime("2019-10-05T09:00:00")!.toISOString()).toBe("2019-10-05T14:00:00.000Z"); // CDT
    expect(chicagoTime("2020-01-08T12:00:00")!.toISOString()).toBe("2020-01-08T18:00:00.000Z"); // CST
  });

  test("rejects junk", () => {
    expect(chicagoTime("0020-04-18T00:00:00")).toBeNull();
    expect(chicagoTime(null)).toBeNull();
  });
});

describe("toEvent", () => {
  const entry = { from: "2019-11-03T00:00:00", to: "2019-11-10T00:00:00", notes: " Board Nomination 2019 \r\n   " };

  test("titles the event from its notes and keeps a later end", () => {
    const e = toEvent({ ...entry, notesArabic: "عمليّة تشكيل مجلس جديد للكنيسة" })!;
    expect(e.title).toBe("Board Nomination 2019");
    expect(e.body).toBe("عمليّة تشكيل مجلس جديد للكنيسة");
    expect(e.endDate! > e.startDate).toBe(true);
    expect(Object.keys(e).every((k) => ["title", "startDate", "endDate", "body"].includes(k))).toBe(true);
  });

  test("drops an Arabic note that repeats the title, and a backwards or broken end", () => {
    expect(toEvent({ ...entry, notesArabic: "board nomination 2019" })!.body).toBeUndefined();
    expect(toEvent({ ...entry, to: "2019-11-02T00:00:00" })!.endDate).toBeUndefined();
    expect(toEvent({ ...entry, to: "0020-04-18T00:00:00" })!.endDate).toBeUndefined();
  });
});
