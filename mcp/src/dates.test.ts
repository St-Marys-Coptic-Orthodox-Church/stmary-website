import { expect, test } from "vitest";
import { toDay, toEventTime } from "./dates.js";

test("date-only fields are stored at noon UTC", () => {
    expect(toDay("2026-12-25").toISOString()).toBe("2026-12-25T12:00:00.000Z");
    expect(toDay("2026-12-25T19:00").toISOString()).toBe("2026-12-25T12:00:00.000Z");
    expect(() => toDay("2026-02-30")).toThrow();
    expect(() => toDay("Christmas")).toThrow();
});

test("event times are Chicago time, in and out of daylight saving", () => {
    expect(toEventTime("2026-12-25T10:00").toISOString()).toBe("2026-12-25T16:00:00.000Z");
    expect(toEventTime("2026-07-04T10:00").toISOString()).toBe("2026-07-04T15:00:00.000Z");
    expect(toEventTime("2026-12-25").toISOString()).toBe("2026-12-25T06:00:00.000Z");
    expect(toEventTime("2026-12-25T10:00:00Z").toISOString()).toBe("2026-12-25T10:00:00.000Z");
    expect(() => toEventTime("next Sunday")).toThrow();
});
