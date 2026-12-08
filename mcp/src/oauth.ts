import { createHash, randomBytes } from "node:crypto";
import type { Request, Response } from "express";
import { getAuth } from "firebase-admin/auth";
import { FieldValue, getFirestore, Timestamp } from "firebase-admin/firestore";
import * as logger from "firebase-functions/logger";
import type { AuthorizationParams, OAuthServerProvider } from "@modelcontextprotocol/sdk/server/auth/provider.js";
import type { OAuthRegisteredClientsStore } from "@modelcontextprotocol/sdk/server/auth/clients.js";
import type { AuthInfo } from "@modelcontextprotocol/sdk/server/auth/types.js";
import {
    InvalidClientMetadataError,
    InvalidGrantError,
    InvalidTokenError
} from "@modelcontextprotocol/sdk/server/auth/errors.js";
import type { OAuthClientInformationFull, OAuthTokenRevocationRequest, OAuthTokens } from "@modelcontextprotocol/sdk/shared/auth.js";
import { COL, isAllowedRedirect, SITE, TTL } from "./config.js";
import { createGrant, deleteGrant, exchangeFirebaseSession, extendGrant } from "./asUser.js";

// OAuth for the Claude and Grok connectors. The person signs in on the CMS's own page
// (mcp-login.html) with the same Google sign-in as the CMS, and only people whose role in
// `admins` is admin get a token. Codes and tokens are stored as SHA-256 hashes, never as
// themselves, and every request re-checks the admin list, so removing someone from
// `admins` cuts them off at once.

const db = () => getFirestore();
const hash = (s: string) => createHash("sha256").update(s).digest("hex");
const secret = () => randomBytes(32).toString("base64url");
const later = (seconds: number) => Timestamp.fromMillis(Date.now() + seconds * 1000);
const expired = (t: Timestamp | undefined) => !t || t.toMillis() < Date.now();

/** The same rule as the CMS's fetchRole: a doc with no role predates roles and is admin. */
export async function isAdmin(email: string | undefined): Promise<boolean> {
    const id = email?.toLowerCase();
    if (!id) return false;
    const snap = await db().collection("admins").doc(id).get();
    if (!snap.exists) return false;
    const role = snap.get("role");
    return role !== "clergy" && role !== "servant";
}

const clientsStore: OAuthRegisteredClientsStore = {
    async getClient(clientId) {
        const snap = await db().collection(COL.clients).doc(clientId).get();
        return snap.exists ? (snap.data() as OAuthClientInformationFull) : undefined;
    },
    async registerClient(client) {
        const refused = client.redirect_uris.filter(u => !isAllowedRedirect(String(u)));
        if (refused.length) {
            // Logged so a connector whose callback changed can be added to ALLOWED_REDIRECTS.
            logger.warn("Refused client registration", { client_name: client.client_name, refused });
            throw new InvalidClientMetadataError(`This server only accepts Claude and Grok connectors. Refused redirect_uri: ${refused.join(", ")}`);
        }
        const full = client as OAuthClientInformationFull;
        await db().collection(COL.clients).doc(full.client_id).set(JSON.parse(JSON.stringify(full)));
        return full;
    }
};

type TokenDoc = { type: "access" | "refresh"; email: string; clientId: string; expiresAt: Timestamp; resource?: string; grantId?: string };

/** grantId links the tokens to the admin's stored Firebase session (asUser.ts), for writes. */
async function issueTokens(clientId: string, email: string, resource?: string, grantId?: string): Promise<OAuthTokens> {
    const access = secret(), refresh = secret();
    const batch = db().batch();
    const base = { email, clientId, createdAt: FieldValue.serverTimestamp(), ...(resource ? { resource } : {}), ...(grantId ? { grantId } : {}) };
    batch.set(db().collection(COL.tokens).doc(hash(access)), { ...base, type: "access", expiresAt: later(TTL.access) });
    batch.set(db().collection(COL.tokens).doc(hash(refresh)), { ...base, type: "refresh", expiresAt: later(TTL.refresh) });
    await batch.commit();
    return { access_token: access, token_type: "Bearer", expires_in: TTL.access, refresh_token: refresh };
}

/** Read and delete a one-time document in one transaction, so it can be used only once. */
async function takeOnce<T>(col: string, id: string): Promise<T | undefined> {
    const ref = db().collection(col).doc(id);
    return db().runTransaction(async tx => {
        const snap = await tx.get(ref);
        if (!snap.exists) return undefined;
        tx.delete(ref);
        return snap.data() as T;
    });
}

type CodeDoc = { clientId: string; redirectUri: string; codeChallenge: string; email: string; expiresAt: Timestamp; resource?: string; grantId?: string };

export const provider: OAuthServerProvider = {
    get clientsStore() {
        return clientsStore;
    },

    /** Remember the request, then send the browser to the CMS's sign-in page. */
    async authorize(client: OAuthClientInformationFull, params: AuthorizationParams, res: Response) {
        const ref = db().collection(COL.requests).doc(secret());
        await ref.set({
            clientId: client.client_id,
            clientName: client.client_name || "An app",
            redirectUri: params.redirectUri,
            codeChallenge: params.codeChallenge,
            state: params.state ?? null,
            resource: params.resource?.href ?? null,
            expiresAt: later(TTL.request)
        });
        res.redirect(`${SITE}/mcp-login.html?req=${encodeURIComponent(ref.id)}`);
    },

    async challengeForAuthorizationCode(client, code) {
        const snap = await db().collection(COL.codes).doc(hash(code)).get();
        const d = snap.data() as CodeDoc | undefined;
        if (!d || d.clientId !== client.client_id || expired(d.expiresAt)) throw new InvalidGrantError("Invalid or expired code");
        return d.codeChallenge;
    },

    async exchangeAuthorizationCode(client, code, _verifier, redirectUri) {
        const d = await takeOnce<CodeDoc>(COL.codes, hash(code));
        if (!d || d.clientId !== client.client_id || expired(d.expiresAt)) throw new InvalidGrantError("Invalid or expired code");
        if (redirectUri && redirectUri !== d.redirectUri) throw new InvalidGrantError("redirect_uri doesn't match");
        if (!(await isAdmin(d.email))) {
            await deleteGrant(d.grantId);
            throw new InvalidGrantError("No longer a CMS admin");
        }
        return issueTokens(client.client_id, d.email, d.resource, d.grantId);
    },

    /** Refresh tokens are single-use: each refresh replaces it with a new one. */
    async exchangeRefreshToken(client, refreshToken) {
        const d = await takeOnce<TokenDoc>(COL.tokens, hash(refreshToken));
        if (!d || d.type !== "refresh" || d.clientId !== client.client_id || expired(d.expiresAt)) {
            throw new InvalidGrantError("Invalid or expired refresh token");
        }
        if (!(await isAdmin(d.email))) {
            await deleteGrant(d.grantId);
            throw new InvalidGrantError("No longer a CMS admin");
        }
        if (d.grantId) await extendGrant(d.grantId);
        return issueTokens(client.client_id, d.email, d.resource, d.grantId);
    },

    async verifyAccessToken(token: string): Promise<AuthInfo> {
        const snap = await db().collection(COL.tokens).doc(hash(token)).get();
        const d = snap.data() as TokenDoc | undefined;
        if (!d || d.type !== "access" || expired(d.expiresAt)) throw new InvalidTokenError("Invalid or expired token");
        if (!(await isAdmin(d.email))) throw new InvalidTokenError("No longer a CMS admin");
        return {
            token,
            clientId: d.clientId,
            scopes: [],
            expiresAt: Math.floor(d.expiresAt.toMillis() / 1000),
            ...(d.resource ? { resource: new URL(d.resource) } : {}),
            extra: { email: d.email, grantId: d.grantId ?? null }
        };
    },

    /** Revoking the refresh token disconnects the app, so its stored session goes too. */
    async revokeToken(_client: OAuthClientInformationFull, request: OAuthTokenRevocationRequest) {
        const d = await takeOnce<TokenDoc>(COL.tokens, hash(request.token));
        if (d?.type === "refresh") await deleteGrant(d.grantId);
    }
};

type RequestDoc = {
    clientId: string; clientName: string; redirectUri: string; codeChallenge: string;
    state: string | null; resource: string | null; expiresAt: Timestamp;
};

/** GET /oauth/request?req=…: the app's name, for the sign-in page to show. Nothing secret. */
export async function describeRequest(req: Request, res: Response) {
    res.set("Cache-Control", "no-store");
    const id = String(req.query.req || "");
    const snap = id ? await db().collection(COL.requests).doc(id).get() : undefined;
    const d = snap?.data() as RequestDoc | undefined;
    if (!d || expired(d.expiresAt)) {
        res.status(404).json({ error: "This sign-in link has expired. Start again from Claude or Grok." });
        return;
    }
    res.json({ clientName: d.clientName });
}

function backTo(d: RequestDoc, params: Record<string, string>) {
    const url = new URL(d.redirectUri);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    if (d.state) url.searchParams.set("state", d.state);
    return url.href;
}

/**
 * POST /oauth/approve (form: req, idToken, decision): the sign-in page's answer. Checks the
 * Google sign-in with the Admin SDK and that the person is a CMS admin, then sends the
 * browser back to Claude or Grok with a one-time code.
 */
export async function approve(req: Request, res: Response) {
    res.set("Cache-Control", "no-store");
    const id = String(req.body?.req || "");
    const d = id ? await takeOnce<RequestDoc>(COL.requests, id) : undefined;
    if (!d || expired(d.expiresAt)) {
        res.status(400).send("This sign-in link has expired. Start again from Claude or Grok.");
        return;
    }
    if (req.body?.decision !== "allow") {
        res.redirect(backTo(d, { error: "access_denied" }));
        return;
    }
    let email: string | undefined, uid: string | undefined;
    try {
        const token = await getAuth().verifyIdToken(String(req.body?.idToken || ""), true);
        if (token.email_verified) {
            email = token.email?.toLowerCase();
            uid = token.uid;
        }
    } catch (e) {
        logger.warn("Bad ID token on approve", { error: String(e) });
    }
    if (!email || !(await isAdmin(email))) {
        logger.warn("Refused MCP sign-in", { email: email ?? null, client: d.clientName });
        res.status(403).send(`${email ?? "That account"} is not a CMS admin, so it can't connect ${d.clientName}. Ask an admin to add you.`);
        return;
    }
    // The Firebase session the page handed over must be the same person's; it lets the
    // server write as them (asUser.ts). Without one, the connection can only read.
    let grantId: string | undefined;
    const session = String(req.body?.refreshToken || "");
    if (session) {
        try {
            const s = await exchangeFirebaseSession(session);
            if (s.uid !== uid) throw new Error("session belongs to someone else");
            grantId = await createGrant({ email, uid: uid!, clientId: d.clientId, firebaseRefreshToken: s.refreshToken });
        } catch (e) {
            logger.warn("Firebase session not stored", { email, error: String(e) });
        }
    }
    const code = secret();
    await db().collection(COL.codes).doc(hash(code)).set({
        clientId: d.clientId,
        redirectUri: d.redirectUri,
        codeChallenge: d.codeChallenge,
        email,
        expiresAt: later(TTL.code),
        ...(d.resource ? { resource: d.resource } : {}),
        ...(grantId ? { grantId } : {})
    });
    logger.info("MCP sign-in approved", { email, client: d.clientName, canWrite: !!grantId });
    res.redirect(backTo(d, { code }));
}
