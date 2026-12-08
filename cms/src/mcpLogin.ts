import { initializeApp } from "firebase/app";
import { getAuth, GoogleAuthProvider, signInWithPopup, type User } from "firebase/auth";
import { firebaseConfig } from "./firebase_config";

// The sign-in page for the Claude and Grok connectors (mcp/src/oauth.ts). Signs in with
// the CMS's Google sign-in, asks the person to allow the app, then posts their ID token
// to /oauth/approve as a normal form submit. The server checks they're a CMS admin.

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const reqId = new URLSearchParams(location.search).get("req") || "";
const auth = getAuth(initializeApp(firebaseConfig));
let clientName = "This app";

function fail(message: string) {
    $("error").textContent = message;
    $("error").hidden = false;
}

function showConsent(user: User) {
    $("signin").hidden = true;
    $("email").textContent = user.email || "";
    $("ask").textContent = `${clientName} will be able to read and change the St. Mary website and CMS as you. You can disconnect it at any time in ${clientName}'s connector settings.`;
    $("consent").hidden = false;
}

async function submit(decision: "allow" | "deny") {
    const user = auth.currentUser;
    for (const b of document.querySelectorAll("button")) b.disabled = true;
    const form = document.createElement("form");
    form.method = "POST";
    form.action = "/oauth/approve";
    const fields: Record<string, string> = { req: reqId, decision, idToken: user && decision === "allow" ? await user.getIdToken(true) : "" };
    for (const [name, value] of Object.entries(fields)) {
        const input = document.createElement("input");
        input.type = "hidden";
        input.name = name;
        input.value = value;
        form.appendChild(input);
    }
    document.body.appendChild(form);
    form.submit();
}

async function start() {
    if (!reqId) {
        $("intro").textContent = "Open this page from Claude or Grok by adding the St. Mary CMS connector.";
        return;
    }
    const res = await fetch(`/oauth/request?req=${encodeURIComponent(reqId)}`);
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
        $("intro").textContent = body.error || "This sign-in link doesn't work. Start again from Claude or Grok.";
        return;
    }
    clientName = body.clientName || clientName;
    $("title").textContent = `Connect ${clientName} to St. Mary CMS`;
    $("intro").textContent = "Sign in with the Google account you use for the CMS. Only CMS admins can connect.";
    $("signin").hidden = false;
    $("google").onclick = async () => {
        try {
            const { user } = await signInWithPopup(auth, new GoogleAuthProvider());
            showConsent(user);
        } catch (e) {
            fail(`Sign-in didn't finish: ${(e as Error).message}`);
        }
    };
    $("allow").onclick = () => void submit("allow");
    $("deny").onclick = () => void submit("deny");
}

start().catch(e => fail(String(e)));
