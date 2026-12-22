import type { AddressInfo } from "node:net";
import express from "express";
import { afterAll, beforeEach, expect, test, vi } from "vitest";

// In-memory Firestore with create(), which fails with code 6 when the document exists.
const store = new Map<string, Record<string, unknown>>();
const snapOf = (path: string) => ({
    id: path.split("/").pop()!, exists: store.has(path), data: () => store.get(path), get: (f: string) => store.get(path)?.[f]
});
vi.mock("firebase-admin/firestore", () => ({
    FieldValue: { serverTimestamp: () => "now" }, Timestamp: {},
    getFirestore: () => ({
        collection: (c: string) => ({
            doc: (id: string) => ({
                id, get: async () => snapOf(`${c}/${id}`),
                update: async (v: object) => { store.set(`${c}/${id}`, { ...store.get(`${c}/${id}`), ...v }); },
                create: async (v: Record<string, unknown>) => {
                    if (store.has(`${c}/${id}`)) throw Object.assign(new Error("exists"), { code: 6 });
                    store.set(`${c}/${id}`, v);
                }
            }),
            get: async () => ({ docs: [], size: 0 })
        }),
        runTransaction: async () => undefined
    })
}));
const logs: unknown[] = [];
vi.mock("firebase-functions/logger", () => ({
    info: (...a: unknown[]) => logs.push(a), warn: (...a: unknown[]) => logs.push(a), error: (...a: unknown[]) => logs.push(a)
}));

const { directoryRouter } = await import("./directoryApi.js");
const { fieldsOf, mapSubmission, parseMultipart, readSubmission, secretMatches, INTAKE, CONFIG, CONFIG_DOC } = await import("./jotformWebhook.js");

const server = express().use("/directory-api", directoryRouter).listen(0);
afterAll(() => void server.close());
const SECRET = "test-secret-not-real";

// Fictional family, made up for these tests.
const ANSWERS = {
    q3_adult1: { first: "Peter", last: "Sample" }, q359_sex359: "Male", q7_phoneNumber: "(630) 555-0101",
    q319_dateOf319: "Jan.", q320_input320: "5", q321_input321: "1980", q6_email: "Peter@Example.com", q12_occupation: "Engineer",
    q285_address285: "1 Test Lane", q286_input286: "2B", q291_input291: "Palatine", q292_input292: "60067",
    q313_name313: ["Choir", "Other"], "q313_name313[other]": "Bookstore",
    q357_howMany357: "1",
    q35_adult2: { first: "Mary", last: "Sample" }, q308_sex308: "Female", q37_phoneNumber37: "6305550102",
    q325_dateOf325: "June", q326_input326: "30", q327_input327: "", q38_email38: "mary@example.com",
    q71_howMany71: "2",
    q240_child1: { first: "John", last: "Sample" }, q307_sex307: "Male", q331_dateOf331: "Mar.", q332_input332: "9", q333_input333: "2015", q244_currentGrade: "5th",
    q247_child2: { first: "Anne", last: "Sample" }, q309_sex309: "Female", q334_dateOf334: "Dec.", q335_input335: "1", q336_input336: "2018", q251_currentGrade: "2nd"
};

function multipart(fields: Record<string, string>, boundary = "----JotFormBoundaryXYZ") {
    const parts = Object.entries(fields).map(([k, v]) =>
        `--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`);
    return { body: parts.join("") + `--${boundary}--\r\n`, type: `multipart/form-data; boundary=${boundary}` };
}

const post = async (body: string, type: string, secret: string | null = SECRET, header?: Record<string, string>) => {
    const q = secret === null ? "" : "?secret=" + encodeURIComponent(secret);
    const res = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/directory-api/jotform-webhook${q}`, {
        method: "POST", headers: { "Content-Type": type, ...header }, body
    });
    return { status: res.status, json: await res.json() as Record<string, unknown> };
};
const intake = () => [...store.entries()].filter(([k]) => k.startsWith(INTAKE + "/"));

beforeEach(() => {
    store.clear();
    logs.length = 0;
    store.set(`${CONFIG}/${CONFIG_DOC}`, { secret: SECRET });
});

test("parses JotForm multipart with rawRequest JSON", () => {
    const { body, type } = multipart({ formID: "1", submissionID: "555000111", rawRequest: JSON.stringify(ANSWERS) });
    const fields = parseMultipart(Buffer.from(body), type);
    expect(fields.submissionID).toBe("555000111");
    const sub = readSubmission(fieldsOf(Buffer.from(body), type));
    expect(sub.submissionId).toBe("555000111");
    expect(sub.answers.q291_input291).toBe("Palatine");
});

test("parses urlencoded bodies with bracketed names", () => {
    const p = new URLSearchParams();
    p.set("submissionID", "42");
    p.set("q3_adult1[first]", "Peter");
    p.set("q3_adult1[last]", "Sample");
    p.append("q313_name313[]", "Choir");
    p.append("q313_name313[]", "Other");
    p.set("q313_name313[other]", "Bookstore");
    const sub = readSubmission(fieldsOf(Buffer.from(p.toString()), "application/x-www-form-urlencoded"));
    expect(sub.submissionId).toBe("42");
    expect(sub.answers.q3_adult1).toEqual({ first: "Peter", last: "Sample" });
    expect(sub.answers.q313_name313).toEqual(["Choir", "Other"]);
    expect(mapSubmission("42", { ...sub.answers, q291_input291: "Palatine" }).people[0].interests).toBe("Choir, Bookstore");
});

test("parses JSON bodies, with rawRequest as an object or the answers at top level", () => {
    const a = readSubmission(fieldsOf(Buffer.from(JSON.stringify({ submissionID: "7", rawRequest: ANSWERS })), "application/json"));
    expect(a.submissionId).toBe("7");
    const b = readSubmission(fieldsOf(Buffer.from(JSON.stringify({ submissionID: 8, ...ANSWERS })), "application/json"));
    expect(b.submissionId).toBe("8");
    expect(b.answers.q3_adult1).toEqual({ first: "Peter", last: "Sample" });
});

test("rejects bad payloads", () => {
    expect(() => readSubmission({ submissionID: "1", rawRequest: "{nope" })).toThrow();
    expect(() => readSubmission({ rawRequest: "{}" })).toThrow();
    expect(() => readSubmission({ submissionID: "../x" })).toThrow();
    expect(() => parseMultipart(Buffer.from(""), "multipart/form-data")).toThrow();
});

test("a field named __proto__ can't change other objects", () => {
    const urlencoded = Buffer.from("submissionID=1&__proto__[polluted]=yes");
    const multi = multipart({ submissionID: "1", "__proto__[polluted]": "yes" });
    try {
        readSubmission(fieldsOf(urlencoded, "application/x-www-form-urlencoded"));
        readSubmission(fieldsOf(Buffer.from(multi.body), multi.type));
        readSubmission({ submissionID: "1", rawRequest: '{"__proto__[polluted]":"yes"}' });
        expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    } finally {
        delete (Object.prototype as Record<string, unknown>).polluted;
    }
});

test("maps the form into a pending intake entry", () => {
    const e = mapSubmission("555000111", ANSWERS, "2026-12-21T00:00:00.000Z");
    expect(e).toMatchObject({
        household: { street: "1 Test Lane, Apt 2B", city: "Palatine", zip: "60067" },
        status: "pending", source: "JotForm directory form", jotformId: "555000111", receivedAt: "2026-12-21T00:00:00.000Z"
    });
    expect(e.people).toEqual([
        { first: "Peter", last: "Sample", relation: "head", sex: "M", dob: "1980-01-05", phone: "(630) 555-0101", email: "peter@example.com", occupation: "Engineer", interests: "Choir, Bookstore" },
        { first: "Mary", last: "Sample", relation: "spouse", sex: "F", bmonth: 5, bday: 30, phone: "(630) 555-0102", email: "mary@example.com" },
        { first: "John", last: "Sample", relation: "son", sex: "M", dob: "2015-03-09", gradeOverride: "5th" },
        { first: "Anne", last: "Sample", relation: "daughter", sex: "F", dob: "2018-12-01", gradeOverride: "2nd" }
    ]);
    // Only fields the intake rules allow.
    expect(Object.keys(e).sort()).toEqual(["household", "jotformId", "people", "receivedAt", "source", "status"]);
});

test("secret comparison", () => {
    expect(secretMatches(SECRET, SECRET)).toBe(true);
    expect(secretMatches("wrong", SECRET)).toBe(false);
    expect(secretMatches("", "")).toBe(false);
    expect(secretMatches(SECRET + "x", SECRET)).toBe(false);
});

test("webhook saves a multipart submission once, and a repeat is a no-op", async () => {
    const { body, type } = multipart({ submissionID: "555000111", rawRequest: JSON.stringify(ANSWERS) });
    expect(await post(body, type)).toEqual({ status: 200, json: { ok: true, duplicate: false } });
    expect(intake().map(([k]) => k)).toEqual([INTAKE + "/j555000111"]);
    store.set(INTAKE + "/j555000111", { ...store.get(INTAKE + "/j555000111"), status: "added" });
    expect(await post(body, type)).toEqual({ status: 200, json: { ok: true, duplicate: true } });
    expect(store.get(INTAKE + "/j555000111")?.status).toBe("added");
    expect(intake()).toHaveLength(1);
});

test("webhook accepts urlencoded and JSON, and a header secret", async () => {
    const p = new URLSearchParams({ submissionID: "101", "q3_adult1[first]": "Peter", "q3_adult1[last]": "Sample" } as Record<string, string>);
    expect((await post(p.toString(), "application/x-www-form-urlencoded")).status).toBe(200);
    expect((await post(JSON.stringify({ submissionID: "102", rawRequest: ANSWERS }), "application/json", null, { "X-Webhook-Secret": SECRET })).status).toBe(200);
    expect(intake().map(([k]) => k).sort()).toEqual([INTAKE + "/j101", INTAKE + "/j102"]);
});

test("webhook refuses a wrong or missing secret, and writes nothing", async () => {
    const { body, type } = multipart({ submissionID: "555000111", rawRequest: JSON.stringify(ANSWERS) });
    expect((await post(body, type, "nope")).status).toBe(401);
    expect((await post(body, type, null)).status).toBe(401);
    expect(intake()).toHaveLength(0);
});

test("webhook is off until a secret is set", async () => {
    const { body, type } = multipart({ submissionID: "555000111", rawRequest: JSON.stringify(ANSWERS) });
    store.delete(`${CONFIG}/${CONFIG_DOC}`);
    expect((await post(body, type)).status).toBe(503);
    store.set(`${CONFIG}/${CONFIG_DOC}`, { secret: "" });
    expect((await post(body, type, "")).status).toBe(503);
    expect(intake()).toHaveLength(0);
});

test("webhook rejects bad bodies and empty submissions", async () => {
    expect((await post(multipart({ submissionID: "1", rawRequest: "{bad" }).body, multipart({}).type)).status).toBe(400);
    expect((await post(multipart({ rawRequest: "{}" }).body, multipart({}).type)).status).toBe(400);
    expect((await post(multipart({ submissionID: "2", rawRequest: "{}" }).body, multipart({}).type)).status).toBe(400);
    expect(intake()).toHaveLength(0);
});

test("nothing personal or secret is logged", async () => {
    const { body, type } = multipart({ submissionID: "555000111", rawRequest: JSON.stringify(ANSWERS) });
    await post(body, type);
    await post(body, type, "nope");
    expect(JSON.stringify(logs)).not.toMatch(/Sample|Peter|Palatine|555|secret/i);
});

test("existing directory API routes still need an app key", async () => {
    const res = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/directory-api/people`);
    expect(res.status).toBe(401);
});
