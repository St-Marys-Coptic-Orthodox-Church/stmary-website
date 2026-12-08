// Checks that a Firebase ID token belongs to a signed-in CMS admin with the
// admin role.
//
// We ask Firestore for that admin's own document in `admins`, using the token
// itself. Firestore checks the token's signature and the security rules (a user
// may read only their own admin doc), so a 200 means a verified, listed admin.

const PROJECT = "stmary-website";

// Reads the email claim without verifying it; Firestore does the verification.
function emailFromToken(token: string): string | null {
  try {
    const payload = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString("utf8"));
    return typeof payload.email === "string" ? payload.email.toLowerCase() : null;
  } catch {
    return null;
  }
}

export async function isAdminToken(token: string | null | undefined): Promise<boolean> {
  if (!token) return false;
  const email = emailFromToken(token);
  if (!email) return false;
  const url = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents/admins/${encodeURIComponent(email)}`;
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
  if (!res.ok) return false;
  // Only the admin role edits the website. Clergy and servants are on the
  // list for the parish directory. A doc with no role predates roles: admin.
  const data = (await res.json().catch(() => null)) as { fields?: { role?: { stringValue?: string } } } | null;
  const role = data?.fields?.role?.stringValue ?? "admin";
  return role === "admin";
}

// Where the CMS runs. Browsers only send the CMS's requests from these origins.
// A CMS running on a developer's computer is allowed only outside production.
const CMS_ORIGINS = new Set([
  "https://stmary-website.web.app",
  "https://stmary-website.firebaseapp.com",
  "https://admin-stmarychicago.web.app",
  "https://admin.stmaryofchicago.org",
  ...(process.env.NODE_ENV === "production" ? [] : ["http://localhost:5173", "http://localhost:5175"]),
]);

/** CORS headers that let the CMS call one of the website's endpoints. */
export function cmsCorsHeaders(request: Request, methods: string): Record<string, string> {
  const origin = request.headers.get("origin") ?? "";
  if (!CMS_ORIGINS.has(origin)) return {};
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": methods,
    "Access-Control-Allow-Headers": "Authorization, Content-Type",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };
}
