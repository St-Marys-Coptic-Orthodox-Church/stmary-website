import { draftMode } from "next/headers";
import type { NextRequest } from "next/server";
import { isAdminToken } from "@/lib/admin";

// Turns on preview (Next.js Draft Mode) for a signed-in CMS admin, then opens
// the homepage. While it's on, the site shows the draft Theme and Site Text.
//
// The CMS submits a form here (POST) with the admin's Firebase ID token, so the
// token never appears in a URL or the logs.
export async function POST(request: NextRequest) {
  const form = await request.formData().catch(() => null);
  const token = form?.get("token");
  if (typeof token !== "string" || !(await isAdminToken(token))) {
    return new Response("Only signed-in CMS admins can preview drafts.", { status: 403 });
  }
  (await draftMode()).enable();
  // A relative Location keeps the browser on the address it used. Behind App
  // Hosting, request.url is the server's internal address (0.0.0.0:8080).
  return new Response(null, { status: 303, headers: { Location: "/" } });
}
