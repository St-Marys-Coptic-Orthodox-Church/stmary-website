import { FieldValue, getFirestore, Timestamp } from "firebase-admin/firestore";
import * as logger from "firebase-functions/logger";
import { COL, TTL, WEB_API_KEY, WEBSITE_URL } from "./config.js";

// Writes go in as the admin who connected the app, not with the server's own access, so
// Firestore applies exactly the rules the CMS is held to. When they pressed Allow, the
// sign-in page handed over their Firebase session (mcpGrants); it is swapped here for a
// short-lived ID token, which also lets the website accept the refresh request.

const PROJECT = process.env.GCLOUD_PROJECT || "stmary-website";
const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST;
const fsHost = process.env.FIRESTORE_EMULATOR_HOST;
const DOCS = fsHost
    ? `http://${fsHost}/v1/projects/${PROJECT}/databases/(default)/documents`
    : `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents`;
const SECURE_TOKEN = authHost
    ? `http://${authHost}/securetoken.googleapis.com/v1/token?key=${WEB_API_KEY}`
    : `https://securetoken.googleapis.com/v1/token?key=${WEB_API_KEY}`;

export const RECONNECT = "This connection was made before editing was added, or its sign-in has expired. Disconnect and reconnect the St. Mary CMS connector, then try again.";

type Grant = { email: string; uid: string; clientId: string; firebaseRefreshToken: string; expiresAt: Timestamp };

/** Swap a Firebase session (refresh token) for an ID token. Never log the tokens. */
export async function exchangeFirebaseSession(refreshToken: string): Promise<{ idToken: string; refreshToken: string; uid: string }> {
    const res = await fetch(SECURE_TOKEN, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: refreshToken })
    });
    const body = await res.json().catch(() => ({})) as { id_token?: string; refresh_token?: string; user_id?: string };
    if (!res.ok || !body.id_token || !body.user_id) throw new Error("Firebase session refused");
    return { idToken: body.id_token, refreshToken: body.refresh_token || refreshToken, uid: body.user_id };
}

/** Store a new grant for an admin's connection, and return its id. */
export async function createGrant(g: Omit<Grant, "expiresAt">): Promise<string> {
    const ref = getFirestore().collection(COL.grants).doc();
    await ref.set({ ...g, expiresAt: Timestamp.fromMillis(Date.now() + TTL.refresh * 1000), createdAt: FieldValue.serverTimestamp() });
    return ref.id;
}

export async function extendGrant(grantId: string) {
    await getFirestore().collection(COL.grants).doc(grantId)
        .update({ expiresAt: Timestamp.fromMillis(Date.now() + TTL.refresh * 1000) }).catch(() => undefined);
}

export async function deleteGrant(grantId: string | undefined) {
    if (grantId) await getFirestore().collection(COL.grants).doc(grantId).delete().catch(() => undefined);
}

const cache = new Map<string, { idToken: string; until: number }>();

/** A current ID token for the grant's admin (cached for most of its hour). */
export async function idTokenFor(grantId: string | undefined): Promise<string> {
    if (!grantId) throw new Error(RECONNECT);
    const hit = cache.get(grantId);
    if (hit && hit.until > Date.now()) return hit.idToken;
    const ref = getFirestore().collection(COL.grants).doc(grantId);
    const g = (await ref.get()).data() as Grant | undefined;
    if (!g || g.expiresAt.toMillis() < Date.now()) throw new Error(RECONNECT);
    let session;
    try {
        session = await exchangeFirebaseSession(g.firebaseRefreshToken);
    } catch {
        throw new Error(RECONNECT);
    }
    if (session.refreshToken !== g.firebaseRefreshToken) await ref.update({ firebaseRefreshToken: session.refreshToken });
    cache.set(grantId, { idToken: session.idToken, until: Date.now() + 50 * 60 * 1000 });
    return session.idToken;
}

type Rest = { stringValue: string } | { integerValue: string } | { doubleValue: number } | { booleanValue: boolean }
    | { nullValue: null } | { timestampValue: string } | { arrayValue: { values: Rest[] } } | { mapValue: { fields: Record<string, Rest> } };

/** A value in Firestore's REST format, typed as the CMS stores it. */
export function encode(v: unknown): Rest {
    if (v === null || v === undefined) return { nullValue: null };
    if (v instanceof Date) return { timestampValue: v.toISOString() };
    if (typeof v === "boolean") return { booleanValue: v };
    if (typeof v === "number") return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
    if (typeof v === "string") return { stringValue: v };
    if (Array.isArray(v)) return { arrayValue: { values: v.map(encode) } };
    return { mapValue: { fields: Object.fromEntries(Object.entries(v as object).map(([k, x]) => [k, encode(x)])) } };
}

async function refused(res: Response, what: string): Promise<never> {
    const detail = await res.text().catch(() => "");
    logger.warn("Write refused", { status: res.status, what, detail: detail.slice(0, 300) });
    if (res.status === 403) throw new Error(`The site's rules refused this change to ${what}. One of the fields isn't allowed or is in the wrong format.`);
    if (res.status === 404) throw new Error(`There is no ${what}.`);
    throw new Error(`Saving ${what} failed (HTTP ${res.status}).`);
}

/** Create a document with a new id, as the admin. Returns the id. */
export async function createAs(idToken: string, collection: string, fields: Record<string, unknown>): Promise<string> {
    const res = await fetch(`${DOCS}/${collection}`, {
        method: "POST",
        headers: { Authorization: `Bearer ${idToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ fields: Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, encode(v)])) })
    });
    if (!res.ok) await refused(res, `a new ${collection} item`);
    const body = await res.json() as { name: string };
    return body.name.split("/").pop()!;
}

/**
 * Change only the given fields of a document, as the admin. With mustExist, a missing
 * document is an error instead of being created.
 */
export async function updateAs(idToken: string, collection: string, id: string, fields: Record<string, unknown>, mustExist = true) {
    const q = new URLSearchParams();
    for (const k of Object.keys(fields)) q.append("updateMask.fieldPaths", k);
    if (mustExist) q.set("currentDocument.exists", "true");
    const res = await fetch(`${DOCS}/${collection}/${encodeURIComponent(id)}?${q}`, {
        method: "PATCH",
        headers: { Authorization: `Bearer ${idToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ fields: Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, encode(v)])) })
    });
    if (!res.ok) await refused(res, `${collection}/${id}`);
}

/**
 * Ask the website to show a change now, as the CMS does after a save. Best effort: if it
 * fails, the site picks the change up within a day.
 */
export async function refreshWebsite(idToken: string, collection: string): Promise<boolean> {
    if (process.env.FUNCTIONS_EMULATOR === "true") return true;
    try {
        const res = await fetch(`${WEBSITE_URL}/api/revalidate`, {
            method: "POST",
            headers: { Authorization: `Bearer ${idToken}`, "Content-Type": "application/json" },
            body: JSON.stringify({ collection })
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return true;
    } catch (e) {
        logger.warn("Website refresh failed", { collection, error: String(e) });
        return false;
    }
}

/** Record a change or a directory lookup: who, which tool, and for writes, before and after. */
export async function audit(entry: { email: string; tool: string; collection?: string; id?: string; before?: unknown; after?: unknown; query?: unknown }) {
    await getFirestore().collection(COL.audit).add(JSON.parse(JSON.stringify({ ...entry, at: new Date().toISOString() })));
}
