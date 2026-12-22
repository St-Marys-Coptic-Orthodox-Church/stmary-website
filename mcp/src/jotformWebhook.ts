import { createHash, timingSafeEqual } from "node:crypto";
import type { Request, Response } from "express";
import { getFirestore } from "firebase-admin/firestore";
import * as logger from "firebase-functions/logger";
import { e164 } from "./texts.js";

// JotForm "St. Mary's Directory" (form 213326608891157) → the CMS intake queue (directoryIntake).
//
//   POST /directory-api/jotform-webhook?secret=<shared secret>
//
// JotForm posts multipart/form-data with the answers as a JSON string in "rawRequest" and the
// submission number in "submissionID". urlencoded and JSON bodies are accepted too. Each new
// submission becomes one pending intake entry, id "j<submissionID>", so clergy can review it in
// the CMS Intake queue and add, merge or dismiss it. Nothing is written to the directory itself.
// A repeated delivery of the same submission changes nothing.
//
// The shared secret is read from the Firestore document directoryConfig/jotformWebhook
// (field "secret"), which browsers can't read or write (firestore.rules denies it).
// With no secret set, the route refuses everything. Nothing from the request is logged.

export const INTAKE = "directoryIntake";
export const CONFIG = "directoryConfig";
export const CONFIG_DOC = "jotformWebhook";
export const SOURCE = "JotForm directory form";

type Answers = Record<string, unknown>;

// ---------- body parsing ----------

/** Multipart/form-data text fields, by name. File parts are skipped. */
export function parseMultipart(buf: Buffer, contentType: string): Record<string, string> {
    const m = /boundary=(?:"([^"]+)"|([^;\s]+))/i.exec(contentType);
    if (!m) throw new BadPayload("Missing multipart boundary");
    const boundary = Buffer.from("--" + (m[1] ?? m[2]));
    const out: Record<string, string> = Object.create(null);
    let pos = buf.indexOf(boundary);
    while (pos !== -1) {
        let start = pos + boundary.length;
        if (buf.subarray(start, start + 2).toString() === "--") break; // closing boundary
        if (buf.subarray(start, start + 2).toString() === "\r\n") start += 2;
        const next = buf.indexOf(boundary, start);
        if (next === -1) break;
        let part = buf.subarray(start, next);
        if (part.subarray(-2).toString() === "\r\n") part = part.subarray(0, -2);
        const sep = part.indexOf("\r\n\r\n");
        if (sep !== -1) {
            const head = part.subarray(0, sep).toString("utf8");
            const name = /content-disposition:[^\r\n]*\bname="([^"]*)"/i.exec(head)?.[1];
            if (name !== undefined && !/filename="/i.test(head)) out[name] = part.subarray(sep + 4).toString("utf8");
        }
        pos = next;
    }
    return out;
}

/** Turns "q3_adult1[first]" style keys into nested objects, as JSON bodies already have them. */
function nest(flat: Record<string, unknown>): Answers {
    // No prototype, here and in the parsers: a field named "__proto__[x]" must not reach Object.prototype.
    const out: Answers = Object.create(null);
    for (const [key, value] of Object.entries(flat)) {
        const m = /^([^\[\]]+)\[([^\]]*)\]$/.exec(key);
        if (!m) {
            if (key.endsWith("[]")) {
                const k = key.slice(0, -2);
                out[k] = [...(Array.isArray(out[k]) ? out[k] as unknown[] : []), ...(Array.isArray(value) ? value : [value])];
            } else out[key] = value;
            continue;
        }
        const [, base, sub] = m;
        const prev = out[base];
        if (sub === "") {
            // "name[]": a checkbox list.
            out[base] = [...(Array.isArray(prev) ? prev : []), ...(Array.isArray(value) ? value : [value])];
            continue;
        }
        if (Array.isArray(prev)) {
            // e.g. "name[other]" beside "name[]": keep the list, store the extra under its full key.
            out[key] = value;
            continue;
        }
        const obj = (prev && typeof prev === "object" ? prev : Object.create(null)) as Answers;
        obj[sub] = value;
        out[base] = obj;
    }
    return out;
}

export class BadPayload extends Error {}

/**
 * The submission number and its answers, from any of the bodies JotForm (or a test) may send.
 * `fields` is the parsed form fields or JSON object; for multipart it holds rawRequest as text.
 */
export function readSubmission(fields: Record<string, unknown>): { submissionId: string; answers: Answers } {
    let answers: Answers;
    const raw = fields.rawRequest;
    if (typeof raw === "string") {
        try {
            const parsed: unknown = JSON.parse(raw);
            if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error();
            answers = nest(parsed as Answers);
        } catch {
            throw new BadPayload("rawRequest isn't valid JSON");
        }
    } else if (raw && typeof raw === "object" && !Array.isArray(raw)) {
        answers = nest(raw as Answers);
    } else {
        const { submissionID: _a, submission_id: _b, formID: _c, ...rest } = fields;
        answers = nest(rest);
    }
    const id = String(fields.submissionID ?? fields.submission_id ?? answers.submissionID ?? "").trim();
    if (!/^\d{1,40}$/.test(id)) throw new BadPayload("Missing or invalid submissionID");
    return { submissionId: id, answers };
}

/** The fields of a request body, whatever its content type. */
export function fieldsOf(body: unknown, contentType: string): Record<string, unknown> {
    const type = contentType.toLowerCase();
    if (Buffer.isBuffer(body)) {
        if (type.includes("multipart/form-data")) return parseMultipart(body, contentType);
        const text = body.toString("utf8");
        if (type.includes("application/json")) return jsonObject(text);
        if (type.includes("application/x-www-form-urlencoded")) return urlencoded(text);
        // No usable content type: guess from the content.
        if (text.trimStart().startsWith("{")) return jsonObject(text);
        return urlencoded(text);
    }
    if (body && typeof body === "object") return body as Record<string, unknown>;
    if (typeof body === "string") return fieldsOf(Buffer.from(body), contentType);
    return {};
}

function jsonObject(text: string): Record<string, unknown> {
    try {
        const v: unknown = JSON.parse(text);
        if (v && typeof v === "object" && !Array.isArray(v)) return v as Record<string, unknown>;
    } catch { /* reported below */ }
    throw new BadPayload("Body isn't a JSON object");
}

function urlencoded(text: string): Record<string, unknown> {
    const out: Record<string, unknown> = Object.create(null);
    for (const [k, v] of new URLSearchParams(text)) {
        if (k in out) out[k] = [...(Array.isArray(out[k]) ? out[k] as string[] : [out[k]]), v];
        else out[k] = v;
    }
    return out;
}

// ---------- mapping ----------

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

type Slot = {
    name: string; sex: string; phone: string; month: string; day: string; year: string;
    email: string; work: string; interests: string; child: boolean;
};

const ADULTS: Slot[] = [
    { name: "q3_adult1", sex: "q359_sex359", phone: "q7_phoneNumber", month: "q319_dateOf319", day: "q320_input320", year: "q321_input321", email: "q6_email", work: "q12_occupation", interests: "q313_name313", child: false },
    { name: "q35_adult2", sex: "q308_sex308", phone: "q37_phoneNumber37", month: "q325_dateOf325", day: "q326_input326", year: "q327_input327", email: "q38_email38", work: "q39_occupation39", interests: "q316_name316", child: false },
    { name: "q48_adult3", sex: "q304_sex", phone: "q50_phoneNumber50", month: "q328_dateOf328", day: "q329_input329", year: "q330_input330", email: "q51_email51", work: "q52_occupation52", interests: "q375_name375", child: false },
    { name: "q368_adult4", sex: "q369_sex369", phone: "q370_phoneNumber370", month: "q371_dateOf", day: "q372_input372", year: "q373_input373", email: "q374_email374", work: "q376_occupation376", interests: "q317_name317", child: false }
];
const CHILDREN: Slot[] = [
    { name: "q240_child1", sex: "q307_sex307", phone: "q242_phoneNumber242", month: "q331_dateOf331", day: "q332_input332", year: "q333_input333", email: "q243_email243", work: "q244_currentGrade", interests: "q349_name349", child: true },
    { name: "q247_child2", sex: "q309_sex309", phone: "q249_phoneNumber249", month: "q334_dateOf334", day: "q335_input335", year: "q336_input336", email: "q250_email250", work: "q251_currentGrade", interests: "q351_name351", child: true },
    { name: "q254_child3", sex: "q310_sex310", phone: "q256_phoneNumber256", month: "q337_dateOf337", day: "q338_input338", year: "q339_input339", email: "q257_email257", work: "q258_currentGrade", interests: "q350_name350", child: true },
    { name: "q261_child4", sex: "q311_sex311", phone: "q263_phoneNumber263", month: "q340_dateOf340", day: "q341_input341", year: "q342_input342", email: "q264_email264", work: "q265_currentGrade", interests: "q352_name352", child: true },
    { name: "q268_child5", sex: "q314_sex314", phone: "q270_phoneNumber270", month: "q343_dateOf343", day: "q344_input344", year: "q345_input345", email: "q271_email271", work: "q272_currentGrade", interests: "q353_name353", child: true },
    { name: "q275_child6", sex: "q315_sex315", phone: "q277_phoneNumber277", month: "q346_dateOf346", day: "q347_input347", year: "q348_input348", email: "q278_email278", work: "q279_currentGrade", interests: "q354_name354", child: true }
];

const str = (v: unknown, max = 300): string =>
    (typeof v === "string" || typeof v === "number" ? String(v) : "").trim().slice(0, max);

function phone(v: unknown): string {
    if (v && typeof v === "object") v = (v as Answers).full ?? "";
    const s = str(v, 50);
    const d = e164(s).slice(2);
    return d ? `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` : s;
}

function interests(a: Answers, key: string): string {
    const v = a[key];
    let list: string[] = [];
    let other = str(a[key + "[other]"]);
    if (Array.isArray(v)) list = v.map(x => str(x));
    else if (v && typeof v === "object") {
        const o = v as Answers;
        other = other || str(o.other);
        list = Object.entries(o).filter(([k]) => k !== "other").map(([, x]) => str(x));
    } else if (typeof v === "string") list = v.split(/\r?\n|;/).map(x => x.trim());
    list = list.filter(x => x && x.toLowerCase() !== "other");
    if (other) list.push(other);
    return list.join(", ").slice(0, 1000);
}

function person(a: Answers, s: Slot, index: number): Record<string, unknown> | null {
    const n = a[s.name];
    const first = str(n && typeof n === "object" ? (n as Answers).first : n, 100);
    const last = str(n && typeof n === "object" ? (n as Answers).last : "", 100);
    if (!first && !last) return null;
    const sexText = str(a[s.sex]).toLowerCase();
    const sex = sexText.startsWith("m") ? "M" : sexText.startsWith("f") ? "F" : "";
    const relation = s.child ? (sex === "M" ? "son" : sex === "F" ? "daughter" : "")
        : index === 0 ? "head" : index === 1 ? "spouse" : "other";
    const p: Record<string, unknown> = { first, last, relation };
    if (sex) p.sex = sex;
    const month = MONTHS.indexOf(str(a[s.month]).toLowerCase().slice(0, 3));
    const day = Number(str(a[s.day]));
    const year = Number(str(a[s.year]));
    if (month >= 0 && day >= 1 && day <= 31) {
        if (year >= 1900 && year <= 2100) p.dob = `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
        else { p.bmonth = month; p.bday = day; }
    }
    const ph = phone(a[s.phone]);
    if (ph) p.phone = ph;
    const email = str(a[s.email], 200).toLowerCase();
    if (email) p.email = email;
    const work = str(a[s.work], 200);
    if (work) p[s.child ? "gradeOverride" : "occupation"] = work;
    const ints = interests(a, s.interests);
    if (ints) p.interests = ints;
    return p;
}

export type IntakeEntry = {
    household: Record<string, string>; people: Record<string, unknown>[];
    status: "pending"; source: string; receivedAt: string; jotformId: string;
};

/** A pending intake entry in the shape the CMS Intake queue reads (cms/src/directory/types.ts, Intake). */
export function mapSubmission(submissionId: string, a: Answers, receivedAt = new Date().toISOString()): IntakeEntry {
    const street = str(a.q285_address285);
    const apt = str(a.q286_input286, 50);
    const household: Record<string, string> = {};
    if (street || apt) household.street = [street, apt && (/^(apt|unit|#)/i.test(apt) ? apt : "Apt " + apt)].filter(Boolean).join(", ");
    const city = str(a.q291_input291, 100);
    if (city) household.city = city;
    const zip = str(a.q292_input292, 10);
    if (zip) household.zip = zip;
    const people = [
        ...ADULTS.map((s, i) => person(a, s, i)),
        ...CHILDREN.map(s => person(a, s, -1))
    ].filter((p): p is Record<string, unknown> => p !== null);
    return { household, people, status: "pending", source: SOURCE, receivedAt, jotformId: submissionId };
}

// ---------- auth ----------

/** Timing-safe comparison of two secrets (compared as hashes, so lengths don't leak). */
export function secretMatches(given: string, expected: string): boolean {
    if (!given || !expected) return false;
    const h = (s: string) => createHash("sha256").update(s).digest();
    return timingSafeEqual(h(given), h(expected));
}

async function configuredSecret(): Promise<string> {
    const snap = await getFirestore().collection(CONFIG).doc(CONFIG_DOC).get();
    return snap.exists ? String(snap.get("secret") ?? "").trim() : "";
}

function presentedSecret(req: Request): string {
    const q = req.query.secret;
    if (typeof q === "string" && q) return q;
    const h = req.get("x-webhook-secret");
    if (h) return h;
    return /^Bearer\s+(\S+)$/i.exec(req.get("authorization") ?? "")?.[1] ?? "";
}

// ---------- handler ----------

export async function jotformWebhook(req: Request, res: Response) {
    res.set("Cache-Control", "private, no-store");
    const expected = await configuredSecret();
    if (!expected) return void res.status(503).json({ error: "The JotForm webhook isn't set up" });
    if (!secretMatches(presentedSecret(req), expected)) return void res.status(401).json({ error: "Wrong or missing webhook secret" });

    let entry: IntakeEntry;
    let submissionId: string;
    try {
        const raw = (req as Request & { rawBody?: Buffer }).rawBody;
        const body = Buffer.isBuffer(req.body) ? req.body : req.body && Object.keys(req.body as object).length ? req.body : raw ?? req.body;
        const sub = readSubmission(fieldsOf(body, req.get("content-type") ?? ""));
        submissionId = sub.submissionId;
        entry = mapSubmission(submissionId, sub.answers);
    } catch (e) {
        if (e instanceof BadPayload) return void res.status(400).json({ error: e.message });
        throw e;
    }
    if (!entry.people.length) return void res.status(400).json({ error: "The submission has no people" });

    const ref = getFirestore().collection(INTAKE).doc("j" + submissionId);
    try {
        await ref.create(entry);
    } catch (e) {
        const code = (e as { code?: unknown }).code;
        if (code === 6 || code === "already-exists") return void res.status(200).json({ ok: true, duplicate: true });
        logger.error("JotForm intake entry not saved", { error: String((e as Error).name ?? "error") });
        return void res.status(500).json({ error: "Couldn't save the submission" });
    }
    logger.info("JotForm intake entry added");
    res.status(200).json({ ok: true, duplicate: false });
}
