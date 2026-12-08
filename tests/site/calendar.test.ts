import { describe, expect, test } from "vitest";
import { churchDay, monthGrid, readMonth, shiftMonth } from "@/lib/calendar";

describe("events calendar", () => {
  test("reads ?month, falling back to the current Chicago month", () => {
    expect(readMonth("2020-04")).toBe("2020-04");
    // 03:00 UTC on Jan 1 is still Dec 31 in Chicago.
    expect(readMonth("2020-13", new Date("2021-01-01T03:00:00Z"))).toBe("2020-12");
    expect(readMonth(["2020-04"], new Date("2021-06-15T12:00:00Z"))).toBe("2021-06");
  });

  test("puts an instant on its Chicago day", () => {
    expect(churchDay("2020-04-04T05:00:00.000Z")).toBe("2020-04-04");
    expect(churchDay("2020-04-04T04:59:00.000Z")).toBe("2020-04-03");
  });

  test("shifts across years", () => {
    expect(shiftMonth("2020-01", -1)).toBe("2019-12");
    expect(shiftMonth("2019-12", 1)).toBe("2020-01");
  });

  test("lays out a month in Sunday-first weeks", () => {
    const weeks = monthGrid("2020-04"); // April 1, 2020 was a Wednesday
    expect(weeks[0]).toEqual([null, null, null, "2020-04-01", "2020-04-02", "2020-04-03", "2020-04-04"]);
    expect(weeks.flat().filter(Boolean)).toHaveLength(30);
    expect(weeks.every((w) => w.length === 7)).toBe(true);
  });
});
