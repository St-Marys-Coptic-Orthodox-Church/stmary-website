"use client";

import { useState } from "react";
import { GoogleAuthProvider, sendSignInLinkToEmail, signInWithPopup } from "firebase/auth";
import { afterSignIn, memberAuth, startSession } from "@/lib/members/firebaseClient";
import { Field, inputClass, Notice, primaryButton, secondaryButton } from "./ui";

export const EMAIL_KEY = "memberSignInEmail";

export default function SignIn({ next }: { next: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [email, setEmail] = useState("");
  const [sentTo, setSentTo] = useState("");

  async function google() {
    setBusy(true);
    setError("");
    try {
      const auth = await memberAuth();
      const { user } = await signInWithPopup(auth, new GoogleAuthProvider());
      const status = await startSession(user);
      window.location.assign(afterSignIn(status, next));
    } catch (e) {
      const code = (e as { code?: string }).code;
      if (code !== "auth/popup-closed-by-user" && code !== "auth/cancelled-popup-request") {
        setError(e instanceof Error && !code ? e.message : "Sign-in didn't finish. Please try again.");
      }
      setBusy(false);
    }
  }

  async function emailLink(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const auth = await memberAuth();
      const url = `${window.location.origin}/sign-in/finish?next=${encodeURIComponent(next)}`;
      await sendSignInLinkToEmail(auth, email.trim(), { url, handleCodeInApp: true });
      window.localStorage.setItem(EMAIL_KEY, email.trim());
      setSentTo(email.trim());
    } catch {
      setError("We couldn't send the link. Check the address and try again.");
    }
    setBusy(false);
  }

  return (
    <div className="max-w-md space-y-8">
      <button type="button" onClick={google} disabled={busy} className={`${primaryButton} w-full`}>
        Continue with Google
      </button>

      <div className="flex items-center gap-3 text-xs text-ink-3">
        <span className="h-px flex-1 bg-hairline" />
        or
        <span className="h-px flex-1 bg-hairline" />
      </div>

      {sentTo ? (
        <Notice>
          We sent a sign-in link to {sentTo}. Open it on this device to finish signing in.
        </Notice>
      ) : (
        <form onSubmit={emailLink} className="space-y-4">
          <Field label="Email me a sign-in link">
            <input
              type="email"
              required
              autoComplete="email"
              className={inputClass}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
            />
          </Field>
          <button type="submit" disabled={busy} className={`${secondaryButton} w-full`}>
            Send link
          </button>
        </form>
      )}

      {error && <Notice tone="error">{error}</Notice>}

      <p className="text-sm text-ink-2">
        Signing in lets you see and update your family&apos;s details in the parish directory. Only adults (18 and over)
        have accounts; children stay on their parents&apos; record.
      </p>
    </div>
  );
}
