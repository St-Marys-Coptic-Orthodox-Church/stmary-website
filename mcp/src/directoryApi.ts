import express, { type NextFunction, type Request, type Response } from "express";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import * as logger from "firebase-functions/logger";
import { bearerKey, e164, hashKey, jsonErrors, newLimiter, validId } from "./texts.js";

// The directory API for other church apps. An admin makes each app a key in the CMS (App access
// page) and picks whose details it sees, which fields, and whether it may suggest corrections:
//
//   Authorization: Bearer <app key>
//
//   GET  /directory-api/people         → { people: [{ familyId, personId, first, last, … }] }
//   POST /directory-api/requests       → 201 { id, status: "pending" }
//        body { familyId, personId, changes: { phone?, email?, street?, city?, state?, zip? }, reportedBy, note? }
//   GET  /directory-api/requests/<id>  → { id, status, reason }   only for the app that sent it
//
// Errors come back as { error }. Nothing here changes the directory: a request waits in
// directoryRequests until clergy or an admin approves it in the CMS (cms/src/directory/requests.ts).
// Visits, engagement levels, website accounts and unlisted families' addresses are never returned.
// No CORS headers, on purpose: a key belongs on an app's server, never in a web page.

export const KEYS = "directoryApiKeys";
export const REQUESTS = "directoryRequests";
/** At most this many undecided requests per app, so a broken or abused app can't bury the review page. */
export const PENDING_LIMIT = 100;

const db = () => getFirestore();

type Person = {
    id?: string; first?: string; last?: string; nickname?: string; phone?: string; email?: string; dob?: string;
    bmonth?: number | ""; bday?: number | ""; rank?: string; parish?: string; status?: string; relation?: string;
};
export type Household = {
    street?: string; city?: string; state?: string; zip?: string; archived?: boolean; unlisted?: boolean; people?: Person[];
};
export type AppKey = { name: string; scope: string; fields: string[]; canRequest: boolean };

/** YYYY-MM-DD, or MM-DD when the year isn't known. bmonth is 0-based. */
function birthday(p: Person): string | null {
    if (p.dob) return p.dob;
    if (typeof p.bmonth !== "number" || !p.bday) return null;
    return [p.bmonth + 1, p.bday].map(n => String(n).padStart(2, "0")).join("-");
}

/** Whether a key covers this person: current members of families that aren't archived, and for a deacons key only those with a deacon rank, chanter and up (who may be children). */
export function covers(key: AppKey, h: Household, p: Person): boolean {
    if (h.archived || !p.id || p.status === "moved" || p.status === "reposed") return false;
    return key.scope === "everyone" || (key.scope === "deacons" && !!p.rank);
}

/** Every field a key can be given, besides the name, which is always included. */
export const FIELDS = ["phone", "email", "address", "birthday", "rank", "parish", "relation"] as const;
/** The fields that existed before "relation" was added. */
const FIELDS_BEFORE_RELATION = ["phone", "email", "address", "birthday", "rank", "parish"];
/** In a key's fields, means every field, including any added later. */
export const ALL_FIELDS = "*";

/**
 * The fields a key may see, decided on each request. A key whose fields include "*" gets every field.
 * So does a key that already lists every field from before "relation" was added ("Select all" in the
 * CMS): it gets every field, including relation and any added later, without being re-created.
 * Any other key gets exactly the fields it lists, so a key with some fields never gains one.
 */
export function allowedFields(key: AppKey): readonly string[] {
    const all = key.fields.includes(ALL_FIELDS) || FIELDS_BEFORE_RELATION.every(f => key.fields.includes(f));
    return all ? FIELDS : key.fields;
}

/** One person as a key may see them: always the name, then only the fields the key was given. */
export function personView(key: AppKey, familyId: string, h: Household, p: Person) {
    const allowed = allowedFields(key);
    const has = (f: string) => allowed.includes(f);
    const at = (v: string | undefined) => (h.unlisted ? null : v || null);
    return {
        familyId, personId: p.id,
        first: p.first || "", last: p.last || "", nickname: p.nickname || null,
        ...(has("phone") && { phone: p.phone || null }),
        ...(has("email") && { email: p.email || null }),
        ...(has("address") && { street: at(h.street), city: at(h.city), state: at(h.state), zip: at(h.zip) }),
        ...(has("birthday") && { birthday: birthday(p) }),
        ...(has("rank") && { rank: p.rank || null }),
        ...(has("parish") && { parish: p.parish || null }),
        ...(has("relation") && { relation: p.relation || null })
    };
}

class BadRequest extends Error {
    status = 400;
    expose = true;
}

const ADDRESS = ["street", "city", "state", "zip"] as const;
const MAX = { phone: 50, email: 200, street: 300, city: 100, state: 50, zip: 10 } as const;
type Field = keyof typeof MAX;

function text(v: unknown, name: string, max: number): string {
    if (typeof v !== "string") throw new BadRequest(`${name} must be text`);
    const s = v.trim();
    if (s.length > max) throw new BadRequest(`${name} is too long (at most ${max} characters)`);
    return s;
}

/** The suggested values, checked and tidied. A blank phone or email means "remove it". */
export function cleanChanges(raw: unknown): Partial<Record<Field, string>> {
    if (!raw || typeof raw !== "object" || Array.isArray(raw) || !Object.keys(raw).length)
        throw new BadRequest("changes must have at least one of: " + Object.keys(MAX).join(", "));
    const out: Partial<Record<Field, string>> = {};
    for (const [k, v] of Object.entries(raw)) {
        if (!Object.hasOwn(MAX, k)) throw new BadRequest(`Can't suggest a change to "${k.slice(0, 50)}". Allowed: ${Object.keys(MAX).join(", ")}`);
        out[k as Field] = text(v, k, MAX[k as Field]);
    }
    if (out.phone) {
        const d = e164(out.phone).slice(2);
        if (!d) throw new BadRequest("phone must be a 10-digit US number");
        out.phone = `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`; // as the CMS's fmtPhone writes it
    }
    if (out.email) {
        out.email = out.email.toLowerCase();
        if (!/^[^\s@,;]+@[^\s@,;]+\.[a-z]{2,}$/.test(out.email)) throw new BadRequest("email doesn't look like an email address");
    }
    if (ADDRESS.some(k => k in out)) {
        if (!ADDRESS.every(k => out[k])) throw new BadRequest("An address needs street, city, state and zip together");
        if (!/^\d{5}(-\d{4})?$/.test(out.zip!)) throw new BadRequest("zip must be a 5-digit ZIP code");
    }
    return out;
}

/** What the directory holds now for the fields being changed, for the reviewer to compare. */
export function currentValues(h: Household, p: Person, changes: Partial<Record<Field, string>>): Partial<Record<Field, string>> {
    return Object.fromEntries(Object.keys(changes).map(k =>
        [k, String((k === "phone" || k === "email" ? p[k] : h[k as (typeof ADDRESS)[number]]) || "")]));
}

const sameChanges = (a: Record<string, unknown>, b: Record<string, unknown>) =>
    Object.keys(a).length === Object.keys(b).length && Object.keys(a).every(k => a[k] === b[k]);

/** Finds the app by its key. Removing the key in the CMS turns the app off at once. */
async function app(req: Request, res: Response, next: NextFunction) {
    res.set("Cache-Control", "private, no-store");
    const key = bearerKey(req.get("authorization"));
    if (!key) return void res.status(401).json({ error: "Send the app key as: Authorization: Bearer <key>" });
    const snap = await db().collection(KEYS).doc(hashKey(key)).get();
    if (!snap.exists) return void res.status(401).json({ error: "Unknown or removed app key" });
    res.locals.keyId = snap.id;
    res.locals.key = {
        name: String(snap.get("name") ?? ""), scope: String(snap.get("scope") ?? ""),
        fields: Array.isArray(snap.get("fields")) ? snap.get("fields") : [], canRequest: snap.get("canRequest") === true
    } satisfies AppKey;
    try {
        await snap.ref.update({ lastUsedAt: FieldValue.serverTimestamp() });
    } catch (e) {
        logger.warn("App key lastUsedAt not saved", { error: String(e) });
    }
    next();
}

// shortcut: reads every family on each call (about 400 documents); cache or page it if apps poll often.
async function people(_req: Request, res: Response) {
    const key: AppKey = res.locals.key;
    const snap = await db().collection("households").get();
    res.json({
        people: snap.docs.flatMap(d => {
            const h = d.data() as Household;
            return (h.people || []).filter(p => covers(key, h, p)).map(p => personView(key, d.id, h, p));
        }).sort((a, b) => a.last.localeCompare(b.last) || a.first.localeCompare(b.first))
    });
}

async function suggest(req: Request, res: Response) {
    const key: AppKey = res.locals.key;
    const keyId: string = res.locals.keyId;
    if (!key.canRequest) return void res.status(403).json({ error: "This app can't suggest corrections" });
    const body = (req.body ?? {}) as Record<string, unknown>;
    const { familyId, personId } = body;
    const changes = cleanChanges(body.changes);
    const reportedBy = text(body.reportedBy, "reportedBy", 200);
    if (!reportedBy) throw new BadRequest("reportedBy must say who noticed the mistake");
    const note = body.note == null ? "" : text(body.note, "note", 1000);

    const result = await db().runTransaction(async tx => {
        const missing = { code: 404, body: { error: "No such person" } };
        if (!validId(familyId) || typeof personId !== "string") return missing;
        const h = (await tx.get(db().collection("households").doc(familyId))).data() as Household | undefined;
        const p = h?.people?.find(x => x.id === personId);
        // The same answer whether they don't exist or this app may not see them.
        if (!h || !p || !covers(key, h, p)) return missing;
        const waiting = await tx.get(db().collection(REQUESTS).where("keyId", "==", keyId).where("status", "==", "pending").limit(PENDING_LIMIT));
        const twin = waiting.docs.find(d => d.get("hid") === familyId && d.get("personId") === personId && sameChanges(d.get("changes"), changes));
        if (twin) return { code: 200, body: { id: twin.id, status: "pending" } };
        if (waiting.size >= PENDING_LIMIT) return { code: 429, body: { error: "Too many corrections are waiting for review. Try again later" } };
        const ref = db().collection(REQUESTS).doc();
        tx.set(ref, {
            hid: familyId, personId, personName: [p.first, p.last].filter(Boolean).join(" "),
            changes, before: currentValues(h, p, changes), note, reportedBy,
            app: key.name, keyId, status: "pending", createdAt: FieldValue.serverTimestamp()
        });
        return { code: 201, body: { id: ref.id, status: "pending" } };
    });
    res.status(result.code).json(result.body);
}

async function requestStatus(req: Request, res: Response) {
    const id = req.params.id;
    const snap = validId(id) ? await db().collection(REQUESTS).doc(id).get() : null;
    if (!snap?.exists || snap.get("keyId") !== res.locals.keyId) return void res.status(404).json({ error: "No such request" });
    res.json({ id, status: snap.get("status"), reason: snap.get("reason") || null });
}

export const directoryRouter = express.Router();
// Its own limit, so busy apps never hold up the text sender devices.
directoryRouter.use(newLimiter(), express.json({ limit: "10kb" }), app);
directoryRouter.get("/people", people);
directoryRouter.post("/requests", suggest);
directoryRouter.get("/requests/:id", requestStatus);
directoryRouter.use((_req, res) => void res.status(404).json({ error: "No such address" }));
directoryRouter.use(jsonErrors);
