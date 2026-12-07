import type { NextRequest } from "next/server";
import { cmsCorsHeaders } from "@/lib/admin";
import { memberAuth, memberDb } from "@/lib/members/firebaseAdmin";
import { MemberError, normalizeEmail } from "@/lib/members/logic";
import {
  decideJoinRequestByClergy,
  decideNameMatchByClergy,
  decideTransferByClergy,
  joinRequestsForClergy,
  nameMatchesForClergy,
  recentEvents,
  transferOwnershipByClergy,
  transferRequestsForClergy,
  undoLink,
} from "@/lib/members/store";

export const dynamic = "force-dynamic";

// For clergy and admins, from the CMS (Directory > Member activity, and the
// Website accounts tab on a family), with the user's ID token:
// GET                                  recent link, join and ownership notices,
//                                      and what's waiting in families with no
//                                      owner: name matches ("is this them?"),
//                                      join requests and transfer requests
// POST { undo: eventId }               undo a link or join
// POST { transfer: { hid, personId } } make that linked member the family's
//                                      owner (the owner moved, reposed, or
//                                      stopped responding)
// POST { nameMatch: { id, approve } }  decide a name match for a family with
//                                      no owner; approved, they link and
//                                      become the owner
// POST { joinRequest: { id, approve, personId?, relation? } }
//                                      decide a join request for a family with
//                                      no owner: link them to a listed adult
//                                      (personId) or add them (relation);
//                                      approved, they become the owner
// POST { transferRequest: { id, approve } }
//                                      decide a transfer request (an invitee
//                                      who says they're the head or spouse)
//                                      for a family with no owner
// The member collections are closed to browsers, so the CMS reads and decides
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

/** Runs the request, so even an unexpected failure reaches the CMS with CORS headers and a message. */
async function handle(request: NextRequest, fn: (email: string) => Promise<Response>) {
  try {
    const email = await clergyEmail(request);
    if (!email) return reply(request, 403, { error: "Clergy and admins only." });
    return await fn(email);
  } catch (error) {
    if (error instanceof MemberError) return reply(request, error.status, { error: error.message });
    console.error("Clergy endpoint failed", error);
    return reply(request, 500, { error: "Something went wrong on the website. Try again in a minute." });
  }
}

export function OPTIONS(request: NextRequest) {
  return new Response(null, { status: 204, headers: cmsCorsHeaders(request, "GET, POST, OPTIONS") });
}

export function GET(request: NextRequest) {
  return handle(request, async () => {
    const db = memberDb();
    const [events, nameMatches, joinRequests, transferRequests] = await Promise.all([
      recentEvents(db),
      nameMatchesForClergy(db),
      joinRequestsForClergy(db),
      transferRequestsForClergy(db),
    ]);
    return reply(request, 200, { events, nameMatches, joinRequests, transferRequests });
  });
}

type Decision = { id: string; approve: boolean; personId?: unknown; relation?: unknown };

const isDecision = (value: unknown): value is Decision =>
  typeof (value as Decision | null)?.id === "string" && typeof (value as Decision | null)?.approve === "boolean";

export function POST(request: NextRequest) {
  return handle(request, async (email) => {
    const body = await request.json().catch(() => null);
    const db = memberDb();
    const { undo, transfer, nameMatch, joinRequest, transferRequest } = body ?? {};
    if (typeof transfer?.hid === "string" && typeof transfer?.personId === "string") {
      await transferOwnershipByClergy(db, transfer.hid, transfer.personId, email);
    } else if (isDecision(nameMatch)) {
      await decideNameMatchByClergy(db, nameMatch.id, nameMatch.approve, email);
    } else if (isDecision(joinRequest)) {
      const { id, approve, personId, relation } = joinRequest;
      await decideJoinRequestByClergy(db, id, { approve, personId, relation }, email);
    } else if (isDecision(transferRequest)) {
      await decideTransferByClergy(db, transferRequest.id, transferRequest.approve, email);
    } else if (typeof undo === "string") {
      await undoLink(db, undo, email);
    } else {
      return reply(request, 400, { error: "Bad request." });
    }
    return reply(request, 200, { ok: true });
  });
}
