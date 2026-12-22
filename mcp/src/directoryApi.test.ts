import type { AddressInfo } from "node:net";
import express from "express";
import { afterAll, beforeEach, expect, test, vi } from "vitest";

// A small in-memory Firestore: documents by path, equality queries, and transactions that just run.
const store = new Map<string, Record<string, unknown>>();
let nextId = 0;
const snapOf = (path: string) => ({
    id: path.split("/").pop()!, exists: store.has(path), data: () => store.get(path), get: (f: string) => store.get(path)?.[f], ref: refOf(path)
});
function refOf(path: string) {
    return {
        id: path.split("/").pop()!, path, get: async () => snapOf(path),
        update: async (v: object) => { store.set(path, { ...store.get(path), ...v }); }
    };
}
function queryOf(col: string, filters: [string, unknown][] = [], max = Infinity) {
    return {
        where: (f: string, _op: string, v: unknown) => queryOf(col, [...filters, [f, v]], max),
        limit: (n: number) => queryOf(col, filters, n),
        doc: (id = "new" + ++nextId) => refOf(`${col}/${id}`),
        get: async () => {
            const docs = [...store.keys()].filter(k => k.startsWith(col + "/") && filters.every(([f, v]) => store.get(k)![f] === v)).slice(0, max).map(snapOf);
            return { docs, size: docs.length };
        }
    };
}
vi.mock("firebase-admin/firestore", () => ({
    FieldValue: { serverTimestamp: () => "now" }, Timestamp: {},
    getFirestore: () => ({
        collection: (c: string) => queryOf(c),
        runTransaction: (fn: (tx: unknown) => unknown) => fn({
            get: (r: { get(): unknown }) => r.get(), set: (r: { path: string }, v: Record<string, unknown>) => store.set(r.path, v)
        })
    })
}));

const { cleanChanges, directoryRouter, KEYS, PENDING_LIMIT, REQUESTS } = await import("./directoryApi.js");
const { hashKey } = await import("./texts.js");

const server = express().use("/directory-api", directoryRouter).listen(0);
afterAll(() => void server.close());
const call = async (key: string, path: string, body?: unknown) => {
    const res = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/directory-api${path}`, {
        method: body === undefined ? "GET" : "POST",
        headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body)
    });
    return { status: res.status, json: await res.json() as Record<string, any>, headers: res.headers };
};
const waiting = () => [...store.entries()].filter(([k]) => k.startsWith(REQUESTS + "/"));

beforeEach(() => {
    store.clear();
    const key = (k: string, v: object) => store.set(`${KEYS}/${hashKey(k)}`, { name: k, scope: "deacons", fields: ["phone"], canRequest: true, ...v });
    key("deacons", {});
    key("readonly", { canRequest: false });
    key("all", { scope: "everyone", fields: ["phone", "email", "address", "birthday", "rank", "parish"] });
    key("broken", { scope: "other", fields: null });
    // Fictional families with relationships, for the relation and all-fields tests.
    key("star", { scope: "everyone", fields: ["*"] });
    key("relation", { scope: "everyone", fields: ["relation"] });
    key("some", { scope: "everyone", fields: ["phone", "email", "address", "birthday", "rank"] });
    store.set("households/f3", { city: "Exampleville", people: [
        { id: "p5", first: "Pat", last: "Sample", relation: "head", phone: "(630) 555-0102" },
        { id: "p6", first: "Sam", last: "Sample", relation: "spouse" },
        { id: "p7", first: "Kim", last: "Sample" }] });
    store.set("households/f1", {
        street: "1 Secret St", city: "Palatine", state: "IL", zip: "60067", unlisted: true, ownerUid: "owner-uid", lat: 42.1, people: [
            { id: "p1", first: "Deacon", last: "Example", rank: "Deacon", phone: "(630) 555-0100", email: "d@example.com", uid: "member-uid", bmonth: 0, bday: 5 },
            { id: "p2", first: "Other", last: "Example", phone: "(630) 555-0101" },
            { id: "p3", first: "Moved", last: "Example", rank: "Reader (Anagnostis)", status: "moved" }]
    });
    store.set("households/f2", { archived: true, people: [{ id: "p4", first: "Old", last: "Family", rank: "Deacon" }] });
});

const ask = { familyId: "f1", personId: "p1", changes: { phone: "630.555.0199" }, reportedBy: "Test Person", note: "Told me Sunday" };

test("an unknown key gets nothing", async () => {
    expect((await call("nope", "/people")).status).toBe(401);
    expect((await call("nope", "/requests", ask)).status).toBe(401);
    expect(waiting()).toHaveLength(0);
});

test("a key sees only its people and its fields", async () => {
    const r = await call("deacons", "/people");
    expect(r.json).toEqual({ people: [{ familyId: "f1", personId: "p1", first: "Deacon", last: "Example", nickname: null, phone: "(630) 555-0100" }] });
    expect(r.headers.get("cache-control")).toContain("no-store");
    expect((await call("broken", "/people")).json).toEqual({ people: [] });
});

test("even a full key never gets unlisted addresses, accounts or pins", async () => {
    const r = await call("all", "/people");
    expect(r.json.people.map((p: { personId: string }) => p.personId)).toEqual(["p1", "p2", "p7", "p5", "p6"]);
    expect(r.json.people[0]).toMatchObject({ birthday: "01-05", street: null, city: null, zip: null });
    expect(JSON.stringify(r.json)).not.toMatch(/Secret|uid|42\.1/);
});

test("a correction waits for review with the current value, and the directory is unchanged", async () => {
    const before = JSON.stringify(store.get("households/f1"));
    const r = await call("deacons", "/requests", ask);
    expect(r.status).toBe(201);
    expect(store.get(`${REQUESTS}/${r.json.id}`)).toMatchObject({
        hid: "f1", personId: "p1", changes: { phone: "(630) 555-0199" }, before: { phone: "(630) 555-0100" },
        status: "pending", app: "deacons", reportedBy: "Test Person"
    });
    expect(JSON.stringify(store.get("households/f1"))).toBe(before);
    // Sent again: the same request, not a second one.
    expect((await call("deacons", "/requests", ask)).json.id).toBe(r.json.id);
    expect(waiting()).toHaveLength(1);
});

test("an app can't suggest without permission, or about people it can't see", async () => {
    expect((await call("readonly", "/requests", ask)).status).toBe(403);
    for (const who of [{ personId: "p2" }, { personId: "p3" }, { familyId: "f2", personId: "p4" }, { familyId: "none" }, { familyId: "a/b" }, { personId: 5 }])
        expect(await call("deacons", "/requests", { ...ask, ...who })).toMatchObject({ status: 404, json: { error: "No such person" } });
    expect((await call("deacons", "/requests", { ...ask, reportedBy: " " })).status).toBe(400);
    expect(waiting()).toHaveLength(0);
});

test("only the app that sent a request can look it up", async () => {
    const { id } = (await call("deacons", "/requests", ask)).json;
    store.set(`${REQUESTS}/${id}`, { ...store.get(`${REQUESTS}/${id}`), status: "rejected", reason: "Old number", decidedBy: "priest@example.com" });
    expect((await call("deacons", "/requests/" + id)).json).toEqual({ id, status: "rejected", reason: "Old number" });
    expect((await call("all", "/requests/" + id)).status).toBe(404);
});

test("an app with too many waiting corrections is refused", async () => {
    for (let i = 0; i < PENDING_LIMIT; i++) store.set(`${REQUESTS}/r${i}`, { keyId: hashKey("deacons"), status: "pending", changes: {} });
    expect((await call("deacons", "/requests", ask)).status).toBe(429);
    expect((await call("all", "/requests", ask)).status).toBe(201);
});

test("suggested values are checked and tidied", () => {
    expect(cleanChanges({ phone: "", email: " A@Example.com " })).toEqual({ phone: "", email: "a@example.com" });
    const address = { street: "2 Main St", city: "Chicago", state: "IL", zip: "60601" };
    expect(cleanChanges(address)).toEqual(address);
    for (const bad of [undefined, {}, [], { phone: "555-0100" }, { phone: 5 }, { email: "nope" }, { street: "2 Main St" },
        { ...address, zip: "6060" }, { ...address, city: "" }, { status: "reposed" }, { rank: "Deacon" }, { constructor: "x" }, { city: "x".repeat(101) }])
        expect(() => cleanChanges(bad)).toThrow();
});

const sample = (r: { json: Record<string, any> }) => r.json.people.filter((p: { familyId: string }) => p.familyId === "f3");

test("a key given relation gets each person's relationship to their family", async () => {
    expect(sample(await call("relation", "/people"))).toEqual([
        { familyId: "f3", personId: "p7", first: "Kim", last: "Sample", nickname: null, relation: null },
        { familyId: "f3", personId: "p5", first: "Pat", last: "Sample", nickname: null, relation: "head" },
        { familyId: "f3", personId: "p6", first: "Sam", last: "Sample", nickname: null, relation: "spouse" }
    ]);
});

test("a key not given relation doesn't get it, and a key with some fields stays as it was", async () => {
    for (const k of ["deacons", "some"]) {
        const r = await call(k, "/people");
        expect(JSON.stringify(r.json)).not.toContain("relation");
    }
    expect(sample(await call("some", "/people"))[1]).toEqual({
        familyId: "f3", personId: "p5", first: "Pat", last: "Sample", nickname: null,
        phone: "(630) 555-0102", email: null, street: null, city: "Exampleville", state: null, zip: null, birthday: null, rank: null
    });
});

test("a key with * gets every field, including relation", async () => {
    expect(sample(await call("star", "/people"))[1]).toEqual({
        familyId: "f3", personId: "p5", first: "Pat", last: "Sample", nickname: null,
        phone: "(630) 555-0102", email: null, street: null, city: "Exampleville", state: null, zip: null,
        birthday: null, rank: null, parish: null, relation: "head"
    });
});

test("an older key that lists every earlier field counts as all fields, so it gets relation", async () => {
    const all = sample(await call("all", "/people"));
    expect(all.map((p: { relation: string | null }) => p.relation)).toEqual([null, "head", "spouse"]);
    expect(all[1]).toEqual(sample(await call("star", "/people"))[1]);
    // Unlisted families' addresses stay withheld for all-fields keys.
    expect((await call("all", "/people")).json.people[0]).toMatchObject({ street: null, city: null });
});
