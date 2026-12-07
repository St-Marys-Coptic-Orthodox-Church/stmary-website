import { revalidatePath, revalidateTag } from "next/cache";
import type { NextRequest } from "next/server";
import { isAdminToken } from "@/lib/admin";
import { collectionTag, COLLECTIONS } from "@/lib/content";

// Called by the CMS (cms/) after an admin saves or deletes something, so the
// change shows on the website right away instead of after the daily refresh.
//
// Auth: the CMS sends the admin's Firebase ID token, checked by isAdminToken.

// Where the CMS runs. Browsers only send the request from these origins.
const CMS_ORIGINS = new Set([
  "https://stmary-website.web.app",
  "https://stmary-website.firebaseapp.com",
  "https://admin-stmarychicago.web.app",
  "https://admin.stmaryofchicago.org",
  "http://localhost:5173",
]);

function corsHeaders(request: NextRequest): Record<string, string> {
  const origin = request.headers.get("origin") ?? "";
  if (!CMS_ORIGINS.has(origin)) return {};
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Authorization, Content-Type",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };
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
