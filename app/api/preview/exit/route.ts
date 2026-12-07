import { draftMode } from "next/headers";

// Turns preview off and returns to the live homepage.
export async function GET() {
  (await draftMode()).disable();
  // A relative Location keeps the browser on the address it used. Behind App
  // Hosting, request.url is the server's internal address (0.0.0.0:8080).
  return new Response(null, { status: 303, headers: { Location: "/" } });
}
