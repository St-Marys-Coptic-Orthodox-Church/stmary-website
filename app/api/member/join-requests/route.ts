import type { NextRequest } from "next/server";
import { memberDb } from "@/lib/members/firebaseAdmin";
import { json, memberAction } from "@/lib/members/http";
import { decideJoinRequest, listJoinRequests, requestJoin } from "@/lib/members/store";

export const dynamic = "force-dynamic";

// Requests waiting for the signed-in head's or spouse's approval.
export function GET(request: NextRequest) {
  return memberAction(request, async (member) => json({ requests: await listJoinRequests(memberDb(), member) }));
}

// { parentEmail, first, last, dob, phone } asks to join a family. The answer is
// always the same, whether or not that family exists.
// { id, approve, personId | relation } is a head's or spouse's decision.
export function POST(request: NextRequest) {
  return memberAction(request, async (member, body) => {
    const db = memberDb();
    if (typeof body.id === "string") {
      await decideJoinRequest(db, member, body.id, body);
      return json({ ok: true });
    }
    await requestJoin(db, member, body);
    return json({ ok: true, message: "Request sent." });
  });
}
