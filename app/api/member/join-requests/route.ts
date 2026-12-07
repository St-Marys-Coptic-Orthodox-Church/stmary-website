import type { NextRequest } from "next/server";
import { memberDb } from "@/lib/members/firebaseAdmin";
import { json, memberAction } from "@/lib/members/http";
import { decideJoinRequest, decideNameMatch, decideTransfer, listRequests, requestJoin } from "@/lib/members/store";

export const dynamic = "force-dynamic";

// Join, transfer and name-match requests waiting for the signed-in owner.
export function GET(request: NextRequest) {
  return memberAction(request, async (member) => json({ requests: await listRequests(memberDb(), member) }));
}

// { parentEmail, first, last, dob, phone } asks to join a family. The answer is
// always the same, whether or not that family exists.
// { id, approve, personId | relation } is the owner's decision on a join request;
// { id, kind: "transfer", approve } on a transfer request;
// { id, kind: "name-match", approve } on "is this them?".
export function POST(request: NextRequest) {
  return memberAction(request, async (member, body) => {
    const db = memberDb();
    if (typeof body.id === "string") {
      if (body.kind === "transfer") await decideTransfer(db, member, body.id, body.approve === true);
      else if (body.kind === "name-match") await decideNameMatch(db, member, body.id, body.approve === true);
      else await decideJoinRequest(db, member, body.id, body);
      return json({ ok: true });
    }
    await requestJoin(db, member, body);
    return json({ ok: true, message: "Request sent." });
  });
}
