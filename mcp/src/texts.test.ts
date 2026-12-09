import { expect, test } from "vitest";
import { bearerKey, claimable, e164, hashKey, LATE_HOURS } from "./texts.js";

const NOW = Date.parse("2026-12-10T12:00:00Z");
const at = (minutes: number) => ({ toMillis: () => NOW + minutes * 60_000 });

test("only scheduled texts whose time has come are claimable", () => {
    expect(claimable({ status: "scheduled", sendAt: at(-1) }, NOW)).toBe(true);
    expect(claimable({ status: "scheduled", sendAt: at(1) }, NOW)).toBe(false);
    for (const status of ["claimed", "sent", "failed", "cancelled"])
        expect(claimable({ status, sendAt: at(-1) }, NOW)).toBe(false);
    expect(claimable({ status: "scheduled", sendAt: "2026-12-10" }, NOW)).toBe(false);
});

test("a text past the late limit waits for approval", () => {
    const late = at(-LATE_HOURS * 60 - 1);
    expect(claimable({ status: "scheduled", sendAt: late }, NOW)).toBe(false);
    expect(claimable({ status: "scheduled", sendAt: late, lateOk: true }, NOW)).toBe(true);
});

test("device keys come from the Authorization header and are stored hashed", () => {
    expect(bearerKey("Bearer abc123")).toBe("abc123");
    expect(bearerKey("bearer  abc123")).toBe("abc123");
    expect(bearerKey("Basic abc123")).toBeNull();
    expect(bearerKey(undefined)).toBeNull();
    expect(hashKey("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
});

test("phones go out as +1 numbers", () => {
    expect(e164("(630) 555-0100")).toBe("+16305550100");
    expect(e164("+1 630 555 0100")).toBe("+16305550100");
    expect(e164("555-0100")).toBe("");
});
