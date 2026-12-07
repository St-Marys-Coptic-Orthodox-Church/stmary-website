import type { NextRequest } from "next/server";
import { memberDb } from "@/lib/members/firebaseAdmin";
import { json, memberAction } from "@/lib/members/http";
import { submitOnboarding } from "@/lib/members/store";

export const dynamic = "force-dynamic";

// A new family, saved for clergy to review in the CMS (directoryIntake).
export function POST(request: NextRequest) {
  return memberAction(request, async (member, body) => {
    await submitOnboarding(memberDb(), member, body);
    return json({ ok: true });
  });
}
