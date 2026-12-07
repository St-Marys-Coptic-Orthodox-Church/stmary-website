import { revalidatePath, revalidateTag } from "next/cache";
import type { NextRequest } from "next/server";
import { cmsCorsHeaders, isAdminToken } from "@/lib/admin";
import { collectionTag, COLLECTIONS } from "@/lib/content";

// Called by the CMS (cms/) after an admin saves or deletes something, so the
// change shows on the website right away instead of after the daily refresh.
//
// Auth: the CMS sends the admin's Firebase ID token, checked by isAdminToken.

function corsHeaders(request: NextRequest) {
  return cmsCorsHeaders(request, "POST, OPTIONS");
}

function reply(request: NextRequest, status: number, body: Record<string, unknown>) {
  return Response.json(body, { status, headers: corsHeaders(request) });
}

export function OPTIONS(request: NextRequest) {
  return new Response(null, { status: 204, headers: corsHeaders(request) });
}

export async function POST(request: NextRequest) {
  const token = request.headers.get("authorization")?.match(/^Bearer (.+)$/)?.[1];
  if (!token) return reply(request, 401, { error: "Sign-in required" });
  if (!(await isAdminToken(token))) return reply(request, 403, { error: "Not an admin" });

  const body = await request.json().catch(() => ({}));
  const name = typeof body.collection === "string" ? body.collection : "";
  if (!(COLLECTIONS as readonly string[]).includes(name)) {
    return reply(request, 400, { error: "Unknown collection" });
  }

  // Expire the collection's cached data now, then rebuild pages on their next visit.
  revalidateTag(collectionTag(name), { expire: 0 });
  revalidatePath("/", "layout");
  return reply(request, 200, { revalidated: name });
}
