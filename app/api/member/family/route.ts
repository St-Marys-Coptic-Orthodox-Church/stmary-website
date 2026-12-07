import type { NextRequest } from "next/server";
import { memberDb } from "@/lib/members/firebaseAdmin";
import { json, memberAction } from "@/lib/members/http";
import { MemberError } from "@/lib/members/logic";
import { getFamily, updateFamily } from "@/lib/members/store";

export const dynamic = "force-dynamic";

// The signed-in member's family, member-safe fields only.
export function GET(request: NextRequest) {
  return memberAction(request, async (member) => {
    const family = await getFamily(memberDb(), member.uid);
    if (!family) throw new MemberError("Your account isn't linked to a family yet.", 404);
    return json({ family });
  });
}

// A head's or spouse's changes: address, phones, emails, children.
export function PATCH(request: NextRequest) {
  return memberAction(request, async (member, body) => {
    const family = await updateFamily(memberDb(), member, body);
    return json({ family });
  });
}
