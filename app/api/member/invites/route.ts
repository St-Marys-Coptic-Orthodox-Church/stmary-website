import type { NextRequest } from "next/server";
import { memberDb } from "@/lib/members/firebaseAdmin";
import { json, memberAction } from "@/lib/members/http";
import { acceptInvite, createInvite } from "@/lib/members/store";

export const dynamic = "force-dynamic";

// { } creates an invite link (the family's owner only).
// { token, personId } or { token, add: {...} } accepts one. The answer is
// { outcome: "joined" }, or { outcome: "requested" } when the invitee said they
// are the head or spouse and the owner must approve.
export function POST(request: NextRequest) {
  return memberAction(request, async (member, body) => {
    const db = memberDb();
    if (typeof body.token === "string") {
      const outcome = await acceptInvite(db, member, body.token, { personId: body.personId, add: body.add });
      return json({ outcome });
    }
    const { token, expiresAt } = await createInvite(db, member);
    return json({ path: `/join/${token}`, expiresAt });
  });
}
