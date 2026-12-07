import type { NextRequest } from "next/server";
import { cmsCorsHeaders } from "@/lib/admin";
import { memberAuth, memberDb } from "@/lib/members/firebaseAdmin";
import { MemberError, normalizeEmail } from "@/lib/members/logic";
import {
  decideNameMatchByClergy,
  nameMatchesForClergy,
  recentEvents,
  transferOwnershipByClergy,
  undoLink,
} from "@/lib/members/store";

export const dynamic = "force-dynamic";

// For clergy and admins, from the CMS, with the user's ID token:
// GET                                  recent link, join and ownership notices,
//                                      and name matches for families with no
//                                      owner ("is this them?")
// POST { undo: eventId }               undo a link or join
// POST { transfer: { hid, personId } } make that linked member the family's
//                                      owner (the owner moved, reposed, or
//                                      stopped responding)
// POST { nameMatch: { id, approve } }  decide a name match for a family with
//                                      no owner; approved, they link and
//                                      become the owner
// memberEvents and memberNameMatches are closed to browsers, so the CMS reads
// them through here.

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
  const db = memberDb();
  const [events, nameMatches] = await Promise.all([recentEvents(db), nameMatchesForClergy(db)]);
  return reply(request, 200, { events, nameMatches });
}

export async function POST(request: NextRequest) {
  const email = await clergyEmail(request);
  if (!email) return reply(request, 403, { error: "Clergy and admins only." });
  const body = await request.json().catch(() => null);
  const transfer = body?.transfer;
  const isTransfer = typeof transfer?.hid === "string" && typeof transfer?.personId === "string";
  const nameMatch = body?.nameMatch;
  const isNameMatch = typeof nameMatch?.id === "string" && typeof nameMatch?.approve === "boolean";
  if (typeof body?.undo !== "string" && !isTransfer && !isNameMatch) return reply(request, 400, { error: "Bad request." });
  try {
    if (isTransfer) await transferOwnershipByClergy(memberDb(), transfer.hid, transfer.personId, email);
    else if (isNameMatch) await decideNameMatchByClergy(memberDb(), nameMatch.id, nameMatch.approve, email);
    else await undoLink(memberDb(), body.undo, email);
    return reply(request, 200, { ok: true });
  } catch (error) {
    if (error instanceof MemberError) return reply(request, error.status, { error: error.message });
    throw error;
  }
}
