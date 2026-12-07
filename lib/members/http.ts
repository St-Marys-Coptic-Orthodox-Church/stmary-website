import "server-only";
import type { NextRequest } from "next/server";
import { currentMember, type Member } from "./session";
import { MemberError } from "./logic";

// Shared by the member route handlers in app/api/member/.

/** JSON that no browser, CDN or Next.js cache may keep. */
export function json(body: unknown, status = 200, init?: ResponseInit) {
  const headers = new Headers(init?.headers);
  headers.set("Cache-Control", "private, no-store");
  return Response.json(body, { ...init, status, headers });
}

/**
 * Changes must come from the site's own pages. The session cookie is
 * SameSite=Lax, which already keeps it off cross-site POSTs; this is a second
 * check. Behind Firebase Hosting the visitor's host is in x-forwarded-host.
 */
export function sameOrigin(request: NextRequest): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return false;
  const host = (request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? "").split(",")[0].trim();
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

/** Turns a MemberError into its message for the page; anything else is logged. */
export function errorResponse(error: unknown) {
  if (error instanceof MemberError) return json({ error: error.message }, error.status);
  console.error("Member request failed", error);
  return json({ error: "Something went wrong. Please try again." }, 500);
}

type Handler = (member: Member, body: Record<string, unknown>) => Promise<Response>;

/** Runs a member request: checks where it came from and who is signed in, and reads the JSON body. */
export async function memberAction(request: NextRequest, handler: Handler): Promise<Response> {
  if (request.method !== "GET" && !sameOrigin(request)) return json({ error: "Not allowed." }, 403);
  try {
    const member = await currentMember();
    if (!member) return json({ error: "Please sign in again." }, 401);
    const body = request.method === "GET" ? {} : await request.json().catch(() => null);
    if (!body || typeof body !== "object" || Array.isArray(body)) return json({ error: "Bad request." }, 400);
    return await handler(member, body as Record<string, unknown>);
  } catch (error) {
    return errorResponse(error);
  }
}
