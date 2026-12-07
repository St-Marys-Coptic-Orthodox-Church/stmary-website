import { cookies } from "next/headers";
import type { NextRequest } from "next/server";
import { memberAuth, memberDb } from "@/lib/members/firebaseAdmin";
import { errorResponse, json, sameOrigin } from "@/lib/members/http";
import { normalizeEmail } from "@/lib/members/logic";
import { HINT_COOKIE, SESSION_COOKIE, SESSION_DAYS } from "@/lib/members/session";
import { endSession } from "@/lib/members/sessionCore";
import { linkOnSignIn } from "@/lib/members/store";

export const dynamic = "force-dynamic";

// Sign-in: the browser signs in with Firebase Auth (Google or an emailed
// link), then posts its fresh ID token here. We check it, swap it for a
// session cookie, and link the account to the directory if we can.
export async function POST(request: NextRequest) {
  if (!sameOrigin(request)) return json({ error: "Not allowed." }, 403);
  const body = await request.json().catch(() => null);
  const idToken = body?.idToken;
  if (typeof idToken !== "string" || idToken.length > 5000) return json({ error: "Bad request." }, 400);
  try {
    const auth = memberAuth();
    const claims = await auth.verifyIdToken(idToken, true).catch(() => null);
    const email = normalizeEmail(claims?.email);
    if (!claims || !email || claims.email_verified !== true) {
      return json({ error: "Sign in with a verified email address." }, 401);
    }
    // Only a sign-in from the last few minutes can start a session.
    if (Date.now() / 1000 - claims.auth_time > 5 * 60) return json({ error: "Please sign in again." }, 401);

    const expiresIn = SESSION_DAYS * 86400 * 1000;
    const session = await auth.createSessionCookie(idToken, { expiresIn });
    const store = await cookies();
    const secure = process.env.NODE_ENV === "production";
    store.set(SESSION_COOKIE, session, { httpOnly: true, secure, sameSite: "lax", path: "/", maxAge: expiresIn / 1000 });
    store.set(HINT_COOKIE, "1", { httpOnly: false, secure, sameSite: "lax", path: "/", maxAge: expiresIn / 1000 });

    // Google's display name, to check against the directory when the email
    // isn't there. Not an email-link account's: those set their own.
    const name = claims.firebase?.sign_in_provider === "google.com" && typeof claims.name === "string" ? claims.name : "";
    const result = await linkOnSignIn(memberDb(), { uid: claims.uid, email }, name);
    return json(result);
  } catch (error) {
    return errorResponse(error);
  }
}

// Sign-out: revokes the session on the server, so a copied cookie stops
// working too, then clears the cookies.
export async function DELETE(request: NextRequest) {
  if (!sameOrigin(request)) return json({ error: "Not allowed." }, 403);
  const store = await cookies();
  try {
    await endSession(memberAuth(), store.get(SESSION_COOKIE)?.value);
  } catch (error) {
    return errorResponse(error);
  }
  store.delete(SESSION_COOKIE);
  store.delete(HINT_COOKIE);
  return json({ ok: true });
}
