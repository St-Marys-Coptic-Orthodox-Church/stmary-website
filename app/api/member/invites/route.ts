import type { NextRequest } from "next/server";
import { memberDb } from "@/lib/members/firebaseAdmin";
import { json, memberAction } from "@/lib/members/http";
import { acceptInvite, createInvite } from "@/lib/members/store";

export const dynamic = "force-dynamic";

// { } creates an invite link (head or spouse only).
// { token, personId } or { token, add: {...} } accepts one.
export function POST(request: NextRequest) {
  return memberAction(request, async (member, body) => {
    const db = memberDb();
    if (typeof body.token === "string") {
      await acceptInvite(db, member, body.token, { personId: body.personId, add: body.add });
      return json({ ok: true });
    }
    const { token, expiresAt } = await createInvite(db, member);
    return json({ path: `/join/${token}`, expiresAt });
  });
}
