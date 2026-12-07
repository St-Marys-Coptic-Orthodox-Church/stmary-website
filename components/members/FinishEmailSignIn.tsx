"use client";

import { useEffect, useState } from "react";
import { isSignInWithEmailLink, signInWithEmailLink } from "firebase/auth";
import { afterSignIn, memberAuth, startSession } from "@/lib/members/firebaseClient";
import { EMAIL_KEY } from "./SignIn";
import { Field, inputClass, Notice, primaryButton } from "./ui";

// Where the emailed sign-in link lands.
export default function FinishEmailSignIn({ next }: { next: string }) {
  const [state, setState] = useState<"working" | "ask" | "bad" | "error">("working");
  const [email, setEmail] = useState("");
  const [error, setError] = useState("");

  async function finish(address: string) {
    setState("working");
    try {
      const auth = await memberAuth();
      const { user } = await signInWithEmailLink(auth, address, window.location.href);
      window.localStorage.removeItem(EMAIL_KEY);
      const status = await startSession(user);
      window.location.assign(afterSignIn(status, next));
    } catch (e) {
      setError(e instanceof Error && !(e as { code?: string }).code ? e.message : "This link didn't work.");
      setState("error");
    }
  }

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const auth = await memberAuth();
      if (cancelled) return;
      if (!isSignInWithEmailLink(auth, window.location.href)) return setState("bad");
      const saved = window.localStorage.getItem(EMAIL_KEY);
      if (saved) await finish(saved);
      else setState("ask");
    })();
    return () => {
      cancelled = true;
    };
    // Runs once, when the link opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (state === "working") return <Notice>Signing you in…</Notice>;
  if (state === "bad")
    return (
      <Notice tone="error">
        This sign-in link isn&apos;t valid. <a href="/sign-in" className="underline">Get a new one</a>.
      </Notice>
    );
  if (state === "error")
    return (
      <Notice tone="error">
        {error} Links work once and expire after a while. <a href="/sign-in" className="underline">Get a new one</a>.
      </Notice>
    );
  return (
    <form
      className="max-w-md space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        finish(email.trim());
      }}
    >
      <p className="text-[0.9375rem] text-ink-2">
        You opened the link on a different device or browser. Enter the email you used, to confirm it&apos;s you.
      </p>
      <Field label="Email">
        <input type="email" required className={inputClass} value={email} onChange={(e) => setEmail(e.target.value)} />
      </Field>
      <button type="submit" className={primaryButton}>
        Sign in
      </button>
    </form>
  );
}
