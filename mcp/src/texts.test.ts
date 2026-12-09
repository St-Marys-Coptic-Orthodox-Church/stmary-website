import type { AddressInfo } from "node:net";
import express from "express";
import { expect, test } from "vitest";
import {
    bearerKey, canSend, CLAIM_LIMIT, claimable, e164, hashKey, LATE_HOURS, planClaim, reportError, reportResult, textsRouter, validId
} from "./texts.js";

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

test("only clergy and admins may send, as in firestore.rules isClergy()", () => {
    expect(canSend(true, "clergy")).toBe(true);
    expect(canSend(true, "admin")).toBe(true);
    expect(canSend(true, undefined)).toBe(true); // predates roles
    for (const role of ["servant", "editor", "", null]) expect(canSend(true, role)).toBe(false);
    expect(canSend(false, undefined)).toBe(false);
});

test("a claim hands out good due texts, soonest first, and fails ones that can't be sent", () => {
    const text = (id: string, minutes: number, extra = {}) =>
        ({ id, data: { status: "scheduled", sendAt: at(minutes), phone: "(630) 555-0100", body: "Hi", ...extra } });
    const { send, bad } = planClaim([
        text("later", -1), text("first", -5), text("future", 5),
        text("noPhone", -3, { phone: "555-0100" }), text("noBody", -2, { body: "  " })
    ], NOW);
    expect(send.map(d => d.id)).toEqual(["first", "later"]);
    expect(bad.map(x => [x.doc.id, x.error])).toEqual([
        ["noPhone", "Not a 10-digit US phone number"], ["noBody", "The message is empty"]]);
    const many = Array.from({ length: CLAIM_LIMIT + 5 }, (_, i) => text("t" + i, -i - 1));
    expect(planClaim(many, NOW).send).toHaveLength(CLAIM_LIMIT);
});

test("a device can report sent only for a text a device claimed", () => {
    const me = "priest@example.com";
    expect(reportResult({ owner: me, status: "scheduled", attempts: 0 }, me, true)).toMatchObject({ code: 409, save: false });
    expect(reportResult({ owner: me, status: "cancelled" }, me, true)).toMatchObject({ code: 409, save: false });
    expect(reportResult({ owner: me, status: "claimed", attempts: 1 }, me, true)).toEqual({ code: 200, save: true });
    // A late report after the CMS's Resend (back to scheduled, claimedAt cleared) still counts.
    expect(reportResult({ owner: me, status: "scheduled", attempts: 1 }, me, true)).toEqual({ code: 200, save: true });
    expect(reportResult({ owner: me, status: "sent", attempts: 1 }, me, true)).toEqual({ code: 200, save: false });
    expect(reportResult({ owner: me, status: "claimed", attempts: 1 }, me, false)).toEqual({ code: 200, save: true });
    expect(reportResult({ owner: me, status: "scheduled", attempts: 1 }, me, false)).toMatchObject({ code: 409, save: false });
    expect(reportResult({ owner: "other@example.com", status: "claimed", attempts: 1 }, me, true)).toMatchObject({ code: 404 });
    expect(reportResult(undefined, me, false)).toMatchObject({ code: 404 });
});

test("text ids from the URL must be plain Firestore ids", () => {
    expect(validId("AbC123xyz_-")).toBe(true);
    for (const id of ["a/b", "", "..", "__name__", "a".repeat(101), undefined]) expect(validId(id)).toBe(false);
});

test("a failure reason is text of at most 500 characters", () => {
    expect(reportError({ error: " no service " })).toBe("no service");
    expect(reportError({ error: { code: 5 } })).toBe('{"code":5}');
    expect(reportError({ error: "x".repeat(600) })).toHaveLength(500);
    expect(reportError(undefined)).toBe("Not sent");
    expect(reportError({ error: "" })).toBe("Not sent");
});

test("the router answers in JSON, before touching Firestore, for no key or a bad body", async () => {
    const server = express().use("/texts", textsRouter).listen(0);
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/texts`;
    try {
        const noKey = await fetch(url + "/claim", { method: "POST" });
        expect(noKey.status).toBe(401);
        expect(await noKey.json()).toHaveProperty("error");
        const badJson = await fetch(url + "/x/failed", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{" });
        expect(badJson.status).toBe(400);
        expect(badJson.headers.get("content-type")).toMatch(/json/);
        expect(noKey.headers.get("ratelimit-policy")).toBeTruthy();
    } finally {
        server.close();
    }
});
