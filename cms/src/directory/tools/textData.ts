/** Writing queued texts (shared by the queue and birthday pages). */
import { serverTimestamp, Timestamp, type DocumentData } from "firebase/firestore";
import { fmtPhone } from "../people";
import type { NewText, TextSource } from "../texts";

/** A new queued text's document. Firestore refuses undefined, so every field has a value. */
export const newDoc = (owner: string, t: NewText & { hid?: string; personId?: string; note?: string; about?: string }, source: TextSource): DocumentData => ({
    owner, phone: fmtPhone(t.phone), body: t.body.trim(), sendAt: Timestamp.fromDate(t.sendAt), status: "scheduled", source,
    toName: (t.toName || "").trim(), hid: t.hid || "", personId: t.personId || "", note: (t.note || "").trim(),
    ...(t.about ? { about: t.about } : {}),
    attempts: 0, createdAt: serverTimestamp(), updatedAt: serverTimestamp()
});
