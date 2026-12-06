import { revalidatePath, revalidateTag } from "next/cache";
import type { NextRequest } from "next/server";
import { collectionTag, COLLECTIONS } from "@/lib/content";

// Called by the CMS (cms/) after an admin saves or deletes something, so the
// change shows on the website right away instead of after the daily refresh.
//
// Auth: the CMS sends the admin's Firebase ID token. We ask Firestore for that
// admin's own document in `admins` using the token itself. Firestore checks the
// token's signature and the security rules (a user may read only their own
// admin doc), so a 200 means the caller is a signed-in, listed admin.

const PROJECT = "stmary-website";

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

// Reads the email claim without verifying it; Firestore does the verification.
function emailFromToken(token: string): string | null {
  try {
    const payload = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString("utf8"));
    return typeof payload.email === "string" ? payload.email.toLowerCase() : null;
  } catch {
    return null;
  }
}

async function isAdmin(token: string): Promise<boolean> {
  const email = emailFromToken(token);
  if (!email) return false;
  const url = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents/admins/${encodeURIComponent(email)}`;
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
  return res.ok;
}

export function OPTIONS(request: NextRequest) {
  return new Response(null, { status: 204, headers: corsHeaders(request) });
}

export async function POST(request: NextRequest) {
  const token = request.headers.get("authorization")?.match(/^Bearer (.+)$/)?.[1];
  if (!token) return reply(request, 401, { error: "Sign-in required" });
  if (!(await isAdmin(token))) return reply(request, 403, { error: "Not an admin" });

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
