import { createHash } from "node:crypto";
import express, { type NextFunction, type Request, type Response } from "express";
import { rateLimit } from "express-rate-limit";
import { FieldValue, getFirestore, Timestamp } from "firebase-admin/firestore";
import * as logger from "firebase-functions/logger";

// The sender-device API for the text queue (cms/src/directory/texts.ts). A device, such as a
// Mac with Messages or an Android SMS gateway, sends a clergy member's texts from their own
// number. It authenticates with a key made in the CMS (Texts page → Sender devices):
//
//   Authorization: Bearer <device key>
//
//   POST /texts/claim            → { texts: [{ id, to, phone, body }] }  the due texts, now claimed
//   POST /texts/<id>/sent        → { ok: true }                         after sending it
//   POST /texts/<id>/failed      → { ok: true }   body { "error": "…" }  when it couldn't be sent
//
// JSON bodies need Content-Type: application/json. Errors come back as { error }.
//
// A device sees only its owner's texts. Claimed texts with no report turn "stuck" in the CMS
// after 30 minutes and are never handed out again on their own, so nobody is texted twice.
// A due text with no usable number or message is marked failed instead of handed out.

export const TEXTS = "textQueue";
export const DEVICES = "textDevices";
/** Same as LATE_HOURS in cms/src/directory/texts.ts: later than this needs approval in the CMS. */
export const LATE_HOURS = 4;
/** At most this many texts per claim, so a device works through a backlog in small steps. */
export const CLAIM_LIMIT = 20;

const db = () => getFirestore();
const now = () => FieldValue.serverTimestamp();

/** The CMS stores only this hash of a key (as the device's document id), never the key. */
export const hashKey = (key: string) => createHash("sha256").update(key).digest("hex");

export const bearerKey = (header: string | undefined) => /^Bearer\s+(\S+)$/i.exec(header ?? "")?.[1] ?? null;

type Millis = { toMillis(): number };
const isTime = (v: unknown): v is Millis => !!v && typeof (v as Millis).toMillis === "function";

/** A text a device may send now: scheduled, its time has come, and not too late unless approved. */
export function claimable(t: { status?: unknown; sendAt?: unknown; lateOk?: unknown }, nowMs: number): boolean {
    if (t.status !== "scheduled" || !isTime(t.sendAt)) return false;
    const past = nowMs - t.sendAt.toMillis();
    return past >= 0 && (past <= LATE_HOURS * 3_600_000 || t.lateOk === true);
}

/** "+16305550100" from any way of writing a US number; "" if it isn't one. */
export function e164(phone: unknown): string {
    let d = String(phone ?? "").replace(/\D/g, "");
    if (d.length === 11 && d[0] === "1") d = d.slice(1);
    return d.length === 10 ? "+1" + d : "";
}

/** Same as isClergy() in firestore.rules: on the admins list as clergy or admin. A doc with no role predates roles and is admin. */
export const canSend = (exists: boolean, role: unknown) => exists && (role === undefined || role === "clergy" || role === "admin");

/** Why a due text can't go out as written, or "" if it can. */
export function unsendable(t: { phone?: unknown; body?: unknown }): string {
    if (!e164(t.phone)) return "Not a 10-digit US phone number";
    if (typeof t.body !== "string" || !t.body.trim()) return "The message is empty";
    return "";
}

type Queued = { status?: unknown; sendAt?: unknown; lateOk?: unknown; phone?: unknown; body?: unknown };

/** The due texts, soonest first: up to CLAIM_LIMIT to hand out, and up to CLAIM_LIMIT that can't be sent as written. */
export function planClaim<D extends { data: Queued }>(docs: D[], nowMs: number): { send: D[]; bad: { doc: D; error: string }[] } {
    const due = docs.filter(d => claimable(d.data, nowMs))
        .sort((a, b) => (a.data.sendAt as Millis).toMillis() - (b.data.sendAt as Millis).toMillis());
    return {
        send: due.filter(d => !unsendable(d.data)).slice(0, CLAIM_LIMIT),
        bad: due.map(doc => ({ doc, error: unsendable(doc.data) })).filter(x => x.error).slice(0, CLAIM_LIMIT)
    };
}

/** What a device's report does to a text: the HTTP status, an error to show, and whether to save the change. */
export function reportResult(t: { owner?: unknown; status?: unknown; attempts?: unknown } | undefined, owner: string, sent: boolean):
    { code: 200 | 404 | 409; error?: string; save: boolean } {
    if (!t || t.owner !== owner) return { code: 404, error: "No such text", save: false };
    if (sent) {
        if (t.status === "sent") return { code: 200, save: false };
        // No device ever claimed it, so none sent it: a wrong or replayed id. Saving would drop the text for good.
        if (!(typeof t.attempts === "number" && t.attempts > 0)) return { code: 409, error: "No device has claimed that text, so it can't have been sent", save: false };
        return { code: 200, save: true };
    }
    if (t.status !== "claimed") return { code: 409, error: "That text isn't claimed, so it can't fail", save: false };
    return { code: 200, save: true };
}

/** A Firestore id a device may name: no slashes, not reserved (__x__). */
export const validId = (id: unknown): id is string => typeof id === "string" && /^[A-Za-z0-9_-]{1,100}$/.test(id) && !/^__.*__$/.test(id);

/** The device's reason a text failed, as text of at most 500 characters. */
export function reportError(body: unknown): string {
    const e = (body as { error?: unknown } | undefined)?.error;
    const s = typeof e === "string" ? e : e == null ? "" : JSON.stringify(e);
    return s.trim().slice(0, 500) || "Not sent";
}

/** Finds the device by its key, and checks its owner is still clergy or an admin. */
async function device(req: Request, res: Response, next: NextFunction) {
    const key = bearerKey(req.get("authorization"));
    if (!key) return void res.status(401).json({ error: "Send the device key as: Authorization: Bearer <key>" });
    const snap = await db().collection(DEVICES).doc(hashKey(key)).get();
    const owner = snap.get("owner");
    if (!snap.exists || typeof owner !== "string" || !owner) return void res.status(401).json({ error: "Unknown or removed device key" });
    const admin = await db().collection("admins").doc(owner).get();
    if (!canSend(admin.exists, admin.get("role"))) return void res.status(403).json({ error: "This key's owner can no longer send texts" });
    res.locals.owner = owner;
    try {
        await snap.ref.update({ lastSeenAt: now() });
    } catch (e) {
        logger.warn("Device lastSeenAt not saved", { error: String(e) });
    }
    next();
}

async function claim(_req: Request, res: Response) {
    const owner: string = res.locals.owner;
    const texts = await db().runTransaction(async tx => {
        // Only texts whose time has come, so a long queue of future texts isn't read (and locked) on every poll.
        // Needs the (owner, status, sendAt) index in firestore.indexes.json; the late check happens in planClaim.
        const snap = await tx.get(db().collection(TEXTS).where("owner", "==", owner).where("status", "==", "scheduled")
            .where("sendAt", "<=", Timestamp.now()));
        const { send, bad } = planClaim(snap.docs.map(d => ({ ref: d.ref, id: d.id, data: d.data() })), Date.now());
        for (const { doc, error } of bad) tx.update(doc.ref, { status: "failed", error, updatedAt: now() });
        for (const d of send) tx.update(d.ref, { status: "claimed", claimedAt: now(), attempts: FieldValue.increment(1), updatedAt: now() });
        return send.map(d => ({ id: d.id, to: String(d.data.toName || ""), phone: e164(d.data.phone), body: String(d.data.body) }));
    });
    res.json({ texts });
}

/** Records a device's report. "sent" wins over any state a device left it in: if it went out, the queue must say so. */
const report = (sent: boolean) => async (req: Request, res: Response) => {
    const owner: string = res.locals.owner;
    const id = req.params.id;
    if (!validId(id)) return void res.status(404).json({ error: "No such text" });
    const ref = db().collection(TEXTS).doc(id);
    const error = reportError(req.body);
    const result = await db().runTransaction(async tx => {
        const snap = await tx.get(ref);
        const r = reportResult(snap.data(), owner, sent);
        if (r.save) tx.update(ref, sent
            ? { status: "sent", sentAt: now(), error: "", updatedAt: now() }
            : { status: "failed", error, updatedAt: now() });
        return r;
    });
    if (result.code === 200) res.json({ ok: true });
    else res.status(result.code).json({ error: result.error });
};

/** Errors as JSON, never Express's HTML page; body-parser's 4xx messages are safe to show. */
export function jsonErrors(err: unknown, _req: Request, res: Response, _next: NextFunction) {
    const e = err as { status?: number; expose?: boolean; message?: string };
    const status = typeof e.status === "number" && e.status >= 400 && e.status < 600 ? e.status : 500;
    if (status >= 500) logger.error("API error", { error: String(err) });
    if (res.headersSent) return;
    res.status(status).json({ error: e.expose && e.message ? e.message : "Server error" });
}

// shortcut: in-memory per instance and keyed by req.ip, which a client can vary through X-Forwarded-For
// behind Hosting; move to a shared store or Cloud Armor if /texts or /directory-api is ever flooded.
export const newLimiter = () => rateLimit({
    windowMs: 60_000,
    limit: 60,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: { error: "Too many requests; try again in a minute" }
});

export const textsRouter = express.Router();
textsRouter.use(newLimiter(), express.json({ limit: "10kb" }), device);
textsRouter.post("/claim", claim);
textsRouter.post("/:id/sent", report(true));
textsRouter.post("/:id/failed", report(false));
textsRouter.use(jsonErrors);
