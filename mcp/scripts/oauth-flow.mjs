import { createHash, randomBytes } from "node:crypto";
// End-to-end check of the connector sign-in and tools against the emulators, with a demo-
// project so nothing reaches real data. From the repo root:
//   npm --prefix mcp run build && npx firebase emulators:exec --only functions,firestore,auth \
//     --project demo-stmary-mcp "node mcp/scripts/oauth-flow.mjs"
const P = process.env.GCLOUD_PROJECT || "demo-stmary-mcp";
if (!P.startsWith("demo-")) throw new Error("Run against a demo- project only");
const FN = `http://${process.env.FUNCTIONS_HOST || "127.0.0.1:5001"}/${P}/us-central1/mcp`;
const FS = `http://${process.env.FIRESTORE_EMULATOR_HOST || "127.0.0.1:8080"}/v1/projects/${P}/databases/(default)/documents`;
const AUTH = `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST || "127.0.0.1:9099"}`;
const CB = "https://claude.ai/api/mcp/auth_callback";
const owner = { Authorization: "Bearer owner", "Content-Type": "application/json" };
let fails = 0;
const check = (name, ok, extra = "") => { console.log(ok ? "PASS" : "FAIL", name, ok ? "" : extra); if (!ok) fails++; };
const b64u = b => b.toString("base64url");

async function seedAdmin(email, role) {
  const fields = role ? { role: { stringValue: role } } : { note: { stringValue: "test" } };
  await fetch(`${FS}/admins/${email}`, { method: "PATCH", headers: owner, body: JSON.stringify({ fields }) });
}
async function idTokenFor(email) {
  const s = await (await fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password: "secret123", returnSecureToken: true }) })).json();
  await fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/projects/${P}/accounts:update`, { method: "POST", headers: owner, body: JSON.stringify({ localId: s.localId, emailVerified: true }) });
  const t = await (await fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password: "secret123", returnSecureToken: true }) })).json();
  return t.idToken;
}
const form = o => new URLSearchParams(o);
const mcp = (token, method, params = {}) => fetch(`${FN}/mcp`, { method: "POST", headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), "Content-Type": "application/json", Accept: "application/json, text/event-stream", "MCP-Protocol-Version": "2025-06-18" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });

async function signIn(clientId, email) {
  const verifier = b64u(randomBytes(32)), challenge = b64u(createHash("sha256").update(verifier).digest());
  const q = form({ response_type: "code", client_id: clientId, redirect_uri: CB, code_challenge: challenge, code_challenge_method: "S256", state: "xyz", resource: "https://admin-stmarychicago.web.app/mcp" });
  const a = await fetch(`${FN}/authorize?${q}`, { redirect: "manual" });
  const loc = a.headers.get("location") || "";
  const req = new URL(loc, "https://x").searchParams.get("req");
  const info = await (await fetch(`${FN}/oauth/request?req=${req}`)).json();
  const approve = await fetch(`${FN}/oauth/approve`, { method: "POST", redirect: "manual", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: form({ req, idToken: await idTokenFor(email), decision: "allow" }) });
  return { a, loc, req, approve, verifier, info };
}

await seedAdmin("tester@example.com"); await seedAdmin("servant@example.com", "servant");

const meta = await (await fetch(`${FN}/.well-known/oauth-authorization-server`)).json();
check("auth server metadata", meta.registration_endpoint === "https://admin-stmarychicago.web.app/register" && meta.code_challenge_methods_supported?.includes("S256"), JSON.stringify(meta));
const prm = await fetch(`${FN}/.well-known/oauth-protected-resource/mcp`);
check("protected resource metadata", prm.ok && (await prm.json()).resource === "https://admin-stmarychicago.web.app/mcp");

const evil = await fetch(`${FN}/register`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ client_name: "Evil", redirect_uris: ["https://evil.example/cb"], token_endpoint_auth_method: "none" }) });
check("stranger's callback refused at registration", evil.status === 400, evil.status);
const reg = await fetch(`${FN}/register`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ client_name: "Claude", redirect_uris: [CB], token_endpoint_auth_method: "none", grant_types: ["authorization_code", "refresh_token"], response_types: ["code"] }) });
const client = await reg.json();
check("Claude's callback registers", reg.status === 201 && client.client_id, JSON.stringify(client));

const noauth = await mcp(null, "tools/list");
check("MCP without a token is 401 with discovery hint", noauth.status === 401 && /resource_metadata/.test(noauth.headers.get("www-authenticate") || ""), noauth.status);

const s = await signIn(client.client_id, "tester@example.com");
check("authorize sends to the CMS sign-in page", s.a.status === 302 && s.loc.startsWith("https://admin-stmarychicago.web.app/mcp-login.html?req="), s.loc);
check("sign-in page learns the app's name", s.info.clientName === "Claude", JSON.stringify(s.info));
const used = await fetch(`${FN}/oauth/request?req=${s.req}`);
check("a used sign-in link no longer works", used.status === 404, used.status);
const back = new URL(s.approve.headers.get("location") || "https://none");
check("approve returns a code to Claude with state", s.approve.status === 302 && back.origin + back.pathname === CB && back.searchParams.get("code") && back.searchParams.get("state") === "xyz", s.approve.status + " " + back);
const code = back.searchParams.get("code");

const tokenReq = (extra) => fetch(`${FN}/token`, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: form({ client_id: client.client_id, ...extra }) });
const bad = await tokenReq({ grant_type: "authorization_code", code, code_verifier: "wrong".repeat(10), redirect_uri: CB });
check("wrong PKCE verifier refused", bad.status === 400, bad.status);
const tok = await (await tokenReq({ grant_type: "authorization_code", code, code_verifier: s.verifier, redirect_uri: CB })).json();
check("code exchanged for tokens", !!tok.access_token && !!tok.refresh_token, JSON.stringify(tok));
const again = await tokenReq({ grant_type: "authorization_code", code, code_verifier: s.verifier, redirect_uri: CB });
check("code works only once", again.status === 400, again.status);

const list = await (await mcp(tok.access_token, "tools/list")).json();
check("tools/list", list.result?.tools?.some(t => t.name === "whoami"), JSON.stringify(list).slice(0, 300));
const who = await (await mcp(tok.access_token, "tools/call", { name: "whoami", arguments: {} })).json();
check("whoami says who signed in", /tester@example.com/.test(who.result?.content?.[0]?.text || ""), JSON.stringify(who).slice(0, 300));
const lc = await (await mcp(tok.access_token, "tools/call", { name: "list_content", arguments: { collection: "announcements", limit: 3 } })).json();
check("list_content runs", !lc.result?.isError && /"collection": "announcements"/.test(lc.result?.content?.[0]?.text || ""), JSON.stringify(lc).slice(0, 300));

const r1 = await (await tokenReq({ grant_type: "refresh_token", refresh_token: tok.refresh_token })).json();
check("refresh gives new tokens", !!r1.access_token && r1.refresh_token !== tok.refresh_token, JSON.stringify(r1));
const r2 = await tokenReq({ grant_type: "refresh_token", refresh_token: tok.refresh_token });
check("old refresh token can't be reused", r2.status === 400, r2.status);

const sv = await signIn(client.client_id, "servant@example.com");
check("a servant (not admin) is refused", sv.approve.status === 403, sv.approve.status);

// Removing someone from admins cuts off their existing token.
await fetch(`${FS}/admins/tester@example.com`, { method: "DELETE", headers: owner });
const cut = await mcp(r1.access_token, "tools/list");
check("token stops working once removed from admins", cut.status === 401, cut.status);

console.log(fails ? `${fails} FAILED` : "ALL PASSED");
process.exit(fails ? 1 : 0);
