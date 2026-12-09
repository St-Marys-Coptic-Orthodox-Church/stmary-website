import { createHash } from "node:crypto";
import express, { type NextFunction, type Request, type Response } from "express";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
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
// A device sees only its owner's texts. Claimed texts with no report turn "stuck" in the CMS
// after 30 minutes and are never handed out again on their own, so nobody is texted twice.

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

/** Finds the device by its key, and checks its owner is still clergy or an admin. */
async function device(req: Request, res: Response, next: NextFunction) {
    const key = bearerKey(req.get("authorization"));
    if (!key) return void res.status(401).json({ error: "Send the device key as: Authorization: Bearer <key>" });
    const snap = await db().collection(DEVICES).doc(hashKey(key)).get();
    const owner = snap.get("owner");
    if (!snap.exists || typeof owner !== "string" || !owner) return void res.status(401).json({ error: "Unknown or removed device key" });
    const admin = await db().collection("admins").doc(owner).get();
    const role = admin.get("role");
    if (!admin.exists || role === "servant") return void res.status(403).json({ error: "This key's owner can no longer send texts" });
    res.locals.owner = owner;
    snap.ref.update({ lastSeenAt: now() }).catch(e => logger.warn("Device lastSeenAt not saved", { error: String(e) }));
    next();
}

async function claim(_req: Request, res: Response) {
    const owner: string = res.locals.owner;
    const texts = await db().runTransaction(async tx => {
        // Two equality filters need no composite index; the time check happens here.
        const snap = await tx.get(db().collection(TEXTS).where("owner", "==", owner).where("status", "==", "scheduled"));
        const t = Date.now();
        const due = snap.docs.filter(d => claimable(d.data(), t))
            .sort((a, b) => a.get("sendAt").toMillis() - b.get("sendAt").toMillis())
            .slice(0, CLAIM_LIMIT);
        for (const d of due) tx.update(d.ref, { status: "claimed", claimedAt: now(), attempts: FieldValue.increment(1), updatedAt: now() });
        return due.map(d => ({ id: d.id, to: d.get("toName") || "", phone: e164(d.get("phone")), body: d.get("body") }));
    });
    res.json({ texts });
}

/** Records a device's report. "sent" always wins: if it went out, the queue must say so. */
const report = (sent: boolean) => async (req: Request, res: Response) => {
    const owner: string = res.locals.owner;
    const ref = db().collection(TEXTS).doc(String(req.params.id));
    const error = String((req.body as { error?: unknown } | undefined)?.error ?? "").slice(0, 500) || "Not sent";
    const code = await db().runTransaction(async tx => {
        const snap = await tx.get(ref);
        if (!snap.exists || snap.get("owner") !== owner) return 404;
        const status = snap.get("status");
        if (sent) {
            if (status !== "sent") tx.update(ref, { status: "sent", sentAt: now(), error: "", updatedAt: now() });
            return 200;
        }
        if (status !== "claimed") return 409;
        tx.update(ref, { status: "failed", error, updatedAt: now() });
        return 200;
    });
    if (code === 200) res.json({ ok: true });
    else res.status(code).json({ error: code === 404 ? "No such text" : "That text isn't claimed, so it can't fail" });
};

export const textsRouter = express.Router();
textsRouter.use(express.json({ limit: "10kb" }), device);
textsRouter.post("/claim", claim);
textsRouter.post("/:id/sent", report(true));
textsRouter.post("/:id/failed", report(false));
