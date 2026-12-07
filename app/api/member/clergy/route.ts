import type { NextRequest } from "next/server";
import { cmsCorsHeaders } from "@/lib/admin";
import { memberAuth, memberDb } from "@/lib/members/firebaseAdmin";
import { MemberError, normalizeEmail } from "@/lib/members/logic";
import { recentEvents, undoLink } from "@/lib/members/store";

export const dynamic = "force-dynamic";

// For clergy and admins, from the CMS: recent "new link" and "joined" notices
// (GET), and undoing one (POST { undo: eventId }). memberEvents is closed to
// browsers, so the CMS reads it through here with the user's ID token.

function reply(request: NextRequest, status: number, body: unknown) {
  return Response.json(body, {
    status,
    headers: { ...cmsCorsHeaders(request, "GET, POST, OPTIONS"), "Cache-Control": "private, no-store" },
  });
}

async function clergyEmail(request: NextRequest): Promise<string | null> {
  const token = request.headers.get("authorization")?.match(/^Bearer (.+)$/)?.[1];
  if (!token) return null;
  const claims = await memberAuth().verifyIdToken(token, true).catch(() => null);
  const email = normalizeEmail(claims?.email);
  if (!claims || !email || claims.email_verified !== true) return null;
  const admin = await memberDb().collection("admins").doc(email).get();
  if (!admin.exists) return null;
  const role = admin.get("role") ?? "admin"; // no role: listed before roles existed
  return role === "admin" || role === "clergy" ? email : null;
}

export function OPTIONS(request: NextRequest) {
  return new Response(null, { status: 204, headers: cmsCorsHeaders(request, "GET, POST, OPTIONS") });
}

export async function GET(request: NextRequest) {
  const email = await clergyEmail(request);
  if (!email) return reply(request, 403, { error: "Clergy and admins only." });
  return reply(request, 200, { events: await recentEvents(memberDb()) });
}

export async function POST(request: NextRequest) {
  const email = await clergyEmail(request);
  if (!email) return reply(request, 403, { error: "Clergy and admins only." });
  const body = await request.json().catch(() => null);
  if (typeof body?.undo !== "string") return reply(request, 400, { error: "Bad request." });
  try {
    await undoLink(memberDb(), body.undo, email);
    return reply(request, 200, { ok: true });
  } catch (error) {
    if (error instanceof MemberError) return reply(request, error.status, { error: error.message });
    throw error;
  }
}
