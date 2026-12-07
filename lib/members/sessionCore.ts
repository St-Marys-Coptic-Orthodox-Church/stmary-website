import type { Auth } from "firebase-admin/auth";
import { normalizeEmail } from "./logic";

// Session checks that take the Auth instance, so tests can use the emulator.

export type SessionUser = { uid: string; email: string; name: string };

/**
 * The member a session cookie belongs to, or null. Checks revocation every
 * time, so a session ended by signing out stops working at once, even if
 * someone kept a copy of the cookie.
 */
export async function verifySession(auth: Auth, cookie: string | undefined): Promise<SessionUser | null> {
  if (!cookie) return null;
  try {
    const claims = await auth.verifySessionCookie(cookie, true);
    const email = normalizeEmail(claims.email);
    if (!email || claims.email_verified !== true) return null;
    return { uid: claims.uid, email, name: typeof claims.name === "string" ? claims.name : "" };
  } catch {
    return null;
  }
}

/**
 * Signing out: revokes the account's refresh tokens, which ends every session
 * cookie issued to it so far, on every device.
 */
export async function endSession(auth: Auth, cookie: string | undefined): Promise<void> {
  const user = await verifySession(auth, cookie);
  if (user) await auth.revokeRefreshTokens(user.uid);
}
