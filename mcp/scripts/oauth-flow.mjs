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
  return { idToken: t.idToken, refreshToken: t.refreshToken };
}
const form = o => new URLSearchParams(o);
const mcp = (token, method, params = {}) => fetch(`${FN}/mcp`, { method: "POST", headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), "Content-Type": "application/json", Accept: "application/json, text/event-stream", "MCP-Protocol-Version": "2025-06-18" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });

async function signIn(clientId, email, withSession = true) {
  const verifier = b64u(randomBytes(32)), challenge = b64u(createHash("sha256").update(verifier).digest());
  const q = form({ response_type: "code", client_id: clientId, redirect_uri: CB, code_challenge: challenge, code_challenge_method: "S256", state: "xyz", resource: "https://admin-stmarychicago.web.app/mcp" });
  const a = await fetch(`${FN}/authorize?${q}`, { redirect: "manual" });
  const loc = a.headers.get("location") || "";
  const req = new URL(loc, "https://x").searchParams.get("req");
  const info = await (await fetch(`${FN}/oauth/request?req=${req}`)).json();
  const t = await idTokenFor(email);
  const approve = await fetch(`${FN}/oauth/approve`, { method: "POST", redirect: "manual", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: form({ req, idToken: t.idToken, refreshToken: withSession ? t.refreshToken : "", decision: "allow" }) });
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

// ---- Editing, appearance and directory tools (as the admin, through Firestore's rules) ----
const call = async (token, name, args = {}) => (await (await mcp(token, "tools/call", { name, arguments: args })).json()).result;
const out = r => { try { return JSON.parse(r.content[0].text); } catch { return r.content[0].text; } };
const at = r1.access_token;
const names = list.result.tools.map(t => t.name);
check("no delete tool exists", !names.some(n => /delete|remove/.test(n)), names.join(","));
check("whoami says it can edit", out(await call(at, "whoami")).canEdit === true);

const created = await call(at, "create_content", { collection: "announcements", fields: { title: "Test feast", date: "2027-01-07", language: "English", body: "Hello" } });
check("create_content works as the admin", !created.isError, JSON.stringify(created).slice(0, 300));
const newId = out(created).created?.id;
const raw = await (await fetch(`${FS}/announcements/${newId}`, { headers: owner })).json();
check("stored types match the CMS (date is a noon-UTC timestamp)", raw.fields?.date?.timestampValue === "2027-01-07T12:00:00Z" && raw.fields?.title?.stringValue === "Test feast", JSON.stringify(raw.fields));
const upd = await call(at, "update_content", { collection: "announcements", id: newId, fields: { title: "Renamed feast" } });
const afterUpd = out(upd).updated;
check("update_content changes only the given field", afterUpd?.title === "Renamed feast" && afterUpd?.body === "Hello", JSON.stringify(upd).slice(0, 300));
const badField = await call(at, "update_content", { collection: "announcements", id: newId, fields: { language: "French" } });
check("a bad value is refused with a reason", badField.isError && /English, Arabic/.test(badField.content[0].text));
const missing = await call(at, "update_content", { collection: "announcements", id: "does-not-exist", fields: { title: "x" } });
check("editing a missing item fails instead of creating it", missing.isError);
const ev = await call(at, "create_content", { collection: "events", fields: { title: "Vespers", startDate: "2027-01-06T18:00" } });
const evRaw = await (await fetch(`${FS}/events/${out(ev).created?.id}`, { headers: owner })).json();
check("event times are stored as Chicago time", evRaw.fields?.startDate?.timestampValue === "2027-01-07T00:00:00Z", JSON.stringify(evRaw.fields?.startDate));

const setSettings = await call(at, "update_site_settings", { fields: { phone: "(847) 555-0100" } });
check("update_site_settings works", !setSettings.isError && out(setSettings).updated?.phone === "(847) 555-0100", JSON.stringify(setSettings).slice(0, 300));

const draft = await call(at, "update_appearance_draft", { kind: "theme", fields: { accentColor: "#1f4e79", textSize: "large" } });
check("theme draft saved", !draft.isError && out(draft).draft?.accentColor === "#1f4e79", JSON.stringify(draft).slice(0, 300));
const pub = await call(at, "publish_appearance", { kind: "theme" });
check("publish makes the draft live", !pub.isError && out(pub).published?.accentColor === "#1f4e79" && out(pub).published?.textSize === "large", JSON.stringify(pub).slice(0, 300));

await fetch(`${FS}/households/fam1`, { method: "PATCH", headers: owner, body: JSON.stringify({ fields: {
  familyName: { stringValue: "Sample" }, street: { stringValue: "1 Hidden Ln" }, city: { stringValue: "Palatine" }, unlisted: { booleanValue: true },
  ownerUid: { stringValue: "secret-owner" },
  people: { arrayValue: { values: [
    { mapValue: { fields: { id: { stringValue: "p1" }, first: { stringValue: "Mina" }, last: { stringValue: "Sample" }, relation: { stringValue: "head" }, status: { stringValue: "active" }, uid: { stringValue: "secret-uid" }, phone: { stringValue: "6305550100" } } } },
    { mapValue: { fields: { id: { stringValue: "p2" }, first: { stringValue: "Mary" }, last: { stringValue: "Sample" }, relation: { stringValue: "spouse" }, status: { stringValue: "visitor" } } } }
  ] } } } }) });
const found = out(await call(at, "search_families", { query: "sample" }));
check("search_families finds the family with status counts", found.totalFamilies >= 1 && found.membersByStatus?.Visitor >= 1, JSON.stringify(found).slice(0, 300));
const byStatus = out(await call(at, "search_families", { status: "visitor" }));
check("search_families filters by status", byStatus.families?.some(f => f.id === "fam1"));
const fam = out(await call(at, "get_family", { id: "fam1" }));
const famText = JSON.stringify(fam);
check("an unlisted family's street is withheld", !famText.includes("1 Hidden Ln") && /withheld/.test(famText), famText.slice(0, 300));
check("account links are never returned", !famText.includes("secret-uid") && !famText.includes("secret-owner"));
const auditSnap = await (await fetch(`${FS}/mcpAudit?pageSize=50`, { headers: owner })).json();
check("changes and lookups are audited", (auditSnap.documents || []).length >= 5, (auditSnap.documents || []).length);

// A connection made without a Firebase session can read but not edit.
const old = await signIn(client.client_id, "tester@example.com", false);
const oldCode = new URL(old.approve.headers.get("location")).searchParams.get("code");
const oldTok = await (await tokenReq({ grant_type: "authorization_code", code: oldCode, code_verifier: old.verifier, redirect_uri: CB })).json();
const oldWrite = await call(oldTok.access_token, "create_content", { collection: "pages", fields: { title: "Nope" } });
check("an old connection is told to reconnect before editing", oldWrite.isError && /reconnect/i.test(oldWrite.content[0].text), JSON.stringify(oldWrite).slice(0, 200));

// Disconnecting (revoking the refresh token) deletes the stored session.
const grantsBefore = ((await (await fetch(`${FS}/mcpGrants?pageSize=50`, { headers: owner })).json()).documents || []).length;
await fetch(`${FN}/revoke`, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: form({ client_id: client.client_id, token: r1.refresh_token }) });
const grantsAfter = ((await (await fetch(`${FS}/mcpGrants?pageSize=50`, { headers: owner })).json()).documents || []).length;
check("disconnecting deletes the stored session", grantsAfter === grantsBefore - 1, `${grantsBefore} -> ${grantsAfter}`);

// Removing someone from admins cuts off their existing token.
await fetch(`${FS}/admins/tester@example.com`, { method: "DELETE", headers: owner });
const cut = await mcp(r1.access_token, "tools/list");
check("token stops working once removed from admins", cut.status === 401, cut.status);

console.log(fails ? `${fails} FAILED` : "ALL PASSED");
process.exit(fails ? 1 : 0);
