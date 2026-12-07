import { draftMode } from "next/headers";
import type { NextRequest } from "next/server";

// Turns preview off and returns to the live homepage.
export async function GET(request: NextRequest) {
  (await draftMode()).disable();
  return Response.redirect(new URL("/", request.url), 303);
}
