// Checks that a Firebase ID token belongs to a signed-in CMS admin.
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
  return res.ok;
}
