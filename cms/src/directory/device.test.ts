import { describe, expect, test } from "vitest";
import { canTextFrom } from "./device";

describe("canTextFrom", () => {
    test("phones and tablets can text", () => {
        expect(canTextFrom("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Mobile/15E148", true)).toBe(true);
        expect(canTextFrom("Mozilla/5.0 (Linux; Android 15; Pixel 9) Mobile Safari/537.36", true)).toBe(true);
        expect(canTextFrom("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1.15", true)).toBe(true); // iPad
    });

    test("computers can't", () => {
        expect(canTextFrom("Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0", false)).toBe(false);
        expect(canTextFrom("Mozilla/5.0 (X11; Linux x86_64) Firefox/133.0", false)).toBe(false);
        expect(canTextFrom("Mozilla/5.0 (X11; CrOS x86_64 16002.0.0) Chrome/131.0", false)).toBe(false);
        expect(canTextFrom("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1.15", false)).toBe(false);
    });
});
