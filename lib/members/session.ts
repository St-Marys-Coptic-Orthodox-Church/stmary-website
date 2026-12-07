import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { memberAuth } from "./firebaseAdmin";
import { normalizeEmail } from "./logic";
import type { Actor } from "./store";

// The member's sign-in lives in a Firebase session cookie, checked with
// firebase-admin on every request.
//
// It must be called __session: Firebase Hosting (stmarychicago.web.app) drops
// every other cookie before the request reaches the site, and keys its cache
// on __session, so one member's page is never served to another.
export const SESSION_COOKIE = "__session";
// A harmless "signed in" flag the navbar reads in the browser to say "My
// family" instead of "Sign in". It grants nothing; the session cookie does.
export const HINT_COOKIE = "member";
export const SESSION_DAYS = 5;

export type Member = Actor & { name: string };

/** The signed-in member, or null. Revoked or expired sessions count as signed out. */
export async function currentMember(): Promise<Member | null> {
  const value = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!value) return null;
  try {
    const claims = await memberAuth().verifySessionCookie(value, true);
    const email = normalizeEmail(claims.email);
    if (!email || claims.email_verified !== true) return null;
    return { uid: claims.uid, email, name: typeof claims.name === "string" ? claims.name : "" };
  } catch {
    return null;
  }
}

/** For member pages: the member, or off to sign in and back here afterwards. */
export async function requireMember(returnTo: string): Promise<Member> {
  const member = await currentMember();
  if (!member) redirect(`/sign-in?next=${encodeURIComponent(returnTo)}`);
  return member;
}
