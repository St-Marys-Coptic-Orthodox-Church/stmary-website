import { describe, expect, test } from "vitest";
import { LOCAL_SITE_URL, SITE_URL, siteUrlFor } from "../publish";
import { callClergy, canUndo, ClergyApiError, familyAccounts, formatWhen, howLinked, waitingCount } from "./memberActivity";
import type { Household } from "./types";

const BASE = "http://site.test";

function fakeFetch(status: number, body: string) {
    const calls: { url: string; init?: RequestInit }[] = [];
    const impl = async (url: string, init?: RequestInit) => {
        calls.push({ url, init });
        return new Response(body, { status });
    };
    return { calls, impl };
}

describe("where the CMS calls the website", () => {
    test("a production build always calls the live site", () => {
        expect(siteUrlFor({ DEV: false, VITE_USE_EMULATORS: "true", VITE_SITE_URL: "http://evil.test" })).toBe(SITE_URL);
        expect(siteUrlFor({ DEV: true })).toBe(SITE_URL);
    });

    test("with the emulators, a local site, configurable", () => {
        expect(siteUrlFor({ DEV: true, VITE_USE_EMULATORS: "true" })).toBe(LOCAL_SITE_URL);
        expect(siteUrlFor({ DEV: true, VITE_USE_EMULATORS: "true", VITE_SITE_URL: "http://localhost:3001/" })).toBe("http://localhost:3001");
    });
});

describe("calling the clergy endpoint", () => {
    test("GET with the token; POST sends the action as JSON", async () => {
        const f = fakeFetch(200, JSON.stringify({ events: [] }));
        expect(await callClergy(BASE, "tok", undefined, f.impl)).toEqual({ events: [] });
        expect(f.calls[0].url).toBe(`${BASE}/api/member/clergy`);
        expect(f.calls[0].init?.method).toBe("GET");
        expect((f.calls[0].init?.headers as Record<string, string>).Authorization).toBe("Bearer tok");

        const g = fakeFetch(200, JSON.stringify({ ok: true }));
        await callClergy(BASE, "tok", { nameMatch: { id: "m1", approve: false } }, g.impl);
        expect(g.calls[0].init?.method).toBe("POST");
        expect(JSON.parse(String(g.calls[0].init?.body))).toEqual({ nameMatch: { id: "m1", approve: false } });
    });

    test("the endpoint's own error message is shown, with the status", async () => {
        const f = fakeFetch(409, JSON.stringify({ error: "This family has an account holder, who decides." }));
        const error = await callClergy<unknown>(BASE, "tok", { undo: "e1" }, f.impl).then(
            () => { throw new Error("expected a failure"); },
            (e: ClergyApiError) => e
        );
        expect(error).toBeInstanceOf(ClergyApiError);
        expect(error.message).toBe("This family has an account holder, who decides.");
        expect(error.status).toBe(409);
    });

    test("a page that isn't JSON, a network failure, and no token each get a plain message", async () => {
        const html = fakeFetch(502, "<html>Bad gateway</html>");
        await expect(callClergy(BASE, "tok", undefined, html.impl)).rejects.toThrow("The website answered with an error (HTTP 502).");
        const down = async () => { throw new TypeError("Failed to fetch"); };
        await expect(callClergy(BASE, "tok", undefined, down)).rejects.toThrow(`Couldn't reach the website (${BASE})`);
        await expect(callClergy(BASE, null, undefined, html.impl)).rejects.toThrow(/signed out/);
        expect(html.calls).toHaveLength(1);
    });
});

describe("notices", () => {
    test("say how the account was linked", () => {
        expect(["linked", "linked-intake", "joined-invite", "joined-request", "joined-name-match", "owner-transfer", "owner-by-clergy"].map(howLinked))
            .toEqual(["Email", "Sign-up approved", "Invite", "Join request", "Name match", "Transfer", "Ownership set by clergy"]);
        expect(howLinked("something-new")).toBe("something-new");
    });

    test("only links and joins not yet undone can be undone", () => {
        expect(canUndo({ undone: false, personId: "p1" })).toBe(true);
        expect(canUndo({ undone: true, personId: "p1" })).toBe(false);
        expect(canUndo({ undone: false, personId: null })).toBe(false);
    });

    test("times read as dates, and nothing for none", () => {
        expect(formatWhen("2026-12-06T15:05:00.000Z", "en-US")).toMatch(/Dec \d, 2026/);
        expect(formatWhen(null)).toBe("");
        expect(formatWhen("not a date")).toBe("");
    });

    test("count everything waiting", () => {
        expect(waitingCount({ nameMatches: [{} as never], joinRequests: [], transferRequests: [{} as never, {} as never] })).toBe(3);
    });
});

describe("a family's website accounts", () => {
    const family: Household = {
        id: "h1",
        ownerUid: "u-head",
        people: [
            { id: "a", first: "Abe", last: "Example", relation: "head", uid: "u-head", status: "active" },
            { id: "b", first: "Bea", last: "Example", relation: "spouse", uid: "u-spouse", status: "active" },
            { id: "c", first: "Cy", last: "Example", relation: "son", uid: "u-son", status: "moved" },
            { id: "d", first: "Di", last: "Example", relation: "daughter", status: "active" }
        ]
    };

    test("lists linked people, the owner, and who ownership can pass to", () => {
        const a = familyAccounts(family);
        expect(a.linked.map(l => [l.person.id, l.owner])).toEqual([["a", true], ["b", false], ["c", false]]);
        expect(a.owner?.id).toBe("a");
        expect(a.ownerGone).toBe(false);
        expect(a.candidates.map(p => p.id)).toEqual(["b"]); // not the owner, nor someone who moved away
    });

    test("an owner who is no longer linked, or reposed, isn't the owner", () => {
        const unlinked = familyAccounts({ ...family, ownerUid: "u-gone" });
        expect(unlinked.owner).toBeNull();
        expect(unlinked.ownerGone).toBe(true);
        expect(unlinked.candidates.map(p => p.id)).toEqual(["a", "b"]);

        const reposed = familyAccounts({ ...family, people: family.people!.map(p => p.id === "a" ? { ...p, status: "reposed" as const } : p) });
        expect(reposed.owner).toBeNull();
        expect(reposed.candidates.map(p => p.id)).toEqual(["b"]);
    });

    test("no owner and nobody linked", () => {
        expect(familyAccounts({ people: [{ id: "x" }] })).toEqual({ linked: [], owner: null, ownerGone: false, candidates: [] });
    });

    test("an archived family has no owner and nobody to pass it to", () => {
        const a = familyAccounts({ ...family, archived: true });
        expect(a.owner).toBeNull();
        expect(a.candidates).toEqual([]);
    });
});
