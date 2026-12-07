"use client";

import { useState } from "react";
import { api } from "@/lib/members/firebaseClient";
import { Card, Field, inputClass, linkButton, Notice, primaryButton, RelationSelect, secondaryButton } from "./ui";

type PersonForm = { first: string; last: string; relation: string; dob: string; phone: string; email: string };
const blank = (relation = ""): PersonForm => ({ first: "", last: "", relation, dob: "", phone: "", email: "" });

/** Shown whenever a join request was sent, whether or not the family exists. */
export function RequestSent() {
  return (
    <Notice>
      Request sent. If your family is registered with that email, the head of your family or their spouse will see
      your request the next time they sign in. Once they approve it, you&apos;ll see your family here.
    </Notice>
  );
}

/**
 * Shown to everyone whose name was checked against the directory, whether or
 * not it matched anyone, and whatever the family decided.
 */
export function NameMatchSent() {
  return (
    <Notice>
      If you&apos;re already listed in the parish directory, we&apos;ve asked your family to confirm it&apos;s you.
      You&apos;ll get access once they do.
    </Notice>
  );
}

export default function Onboarding({ email, requestSent = false }: { email: string; requestSent?: boolean }) {
  const [path, setPath] = useState<"" | "join" | "new">("");
  const [done, setDone] = useState<"" | "join" | "new">("");

  if (done === "join") return <RequestSent />;
  if (done === "new")
    return (
      <div className="space-y-4">
        <Notice>
          Thank you. Your family&apos;s details are with the clergy, who will add you to the directory. Once they do,
          sign in again to see your family here.
        </Notice>
        {/* The form's name is always checked, so this always shows. */}
        <NameMatchSent />
      </div>
    );

  return (
    <div className="space-y-8">
      <p className="text-[0.9375rem] leading-7 text-ink-2">
        {requestSent ? (
          "Wrong email, or still waiting? You can send another request, or register your family yourself."
        ) : (
          <>
            We couldn&apos;t find {email} in the parish directory. Is your family already registered with St.
            Mary&apos;s?
          </>
        )}
      </p>
      <div className="flex flex-wrap gap-3">
        <button type="button" className={path === "join" ? primaryButton : secondaryButton} onClick={() => setPath("join")}>
          {requestSent ? "Send another request" : "Yes, a parent registered us"}
        </button>
        <button type="button" className={path === "new" ? primaryButton : secondaryButton} onClick={() => setPath("new")}>
          {requestSent ? "Register my family instead" : "No, register my family"}
        </button>
      </div>
      {path === "join" && <JoinRequestForm onDone={() => setDone("join")} />}
      {path === "new" && <NewFamilyForm email={email} onDone={() => setDone("new")} />}
    </div>
  );
}

function JoinRequestForm({ onDone }: { onDone: () => void }) {
  const [form, setForm] = useState({ parentEmail: "", first: "", last: "", dob: "", phone: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (f: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [f]: e.target.value });

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api("/api/member/join-requests", "POST", form);
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't send.");
      setBusy(false);
    }
  }

  return (
    <Card>
      <form onSubmit={submit} className="space-y-4">
        <p className="text-[0.9375rem] text-ink-2">
          We&apos;ll ask the head of your family or their spouse to approve you. Use the email they use with the
          church.
        </p>
        <Field label="Your parent's email">
          <input className={inputClass} type="email" required value={form.parentEmail} onChange={set("parentEmail")} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Your first name">
            <input className={inputClass} required value={form.first} onChange={set("first")} />
          </Field>
          <Field label="Your last name">
            <input className={inputClass} required value={form.last} onChange={set("last")} />
          </Field>
          <Field label="Your birthday">
            <input className={inputClass} type="date" required value={form.dob} onChange={set("dob")} />
          </Field>
          <Field label="Your phone (optional)">
            <input className={inputClass} type="tel" value={form.phone} onChange={set("phone")} />
          </Field>
        </div>
        {error && <Notice tone="error">{error}</Notice>}
        <button type="submit" disabled={busy} className={primaryButton}>
          Send request
        </button>
      </form>
    </Card>
  );
}

function NewFamilyForm({ email, onDone }: { email: string; onDone: () => void }) {
  const [address, setAddress] = useState({ street: "", city: "", state: "IL", zip: "" });
  const [people, setPeople] = useState<PersonForm[]>([{ ...blank("head"), email }]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const setPerson = (i: number, f: keyof PersonForm, v: string) =>
    setPeople(people.map((p, j) => (j === i ? { ...p, [f]: v } : p)));

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api("/api/member/onboarding", "POST", { address, people });
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't send.");
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-8">
      <Card>
        <h2 className="mb-4 font-display text-2xl text-ink">Address</h2>
        <div className="grid gap-4 sm:grid-cols-6">
          <Field label="Street" className="sm:col-span-6">
            <input className={inputClass} required value={address.street} onChange={(e) => setAddress({ ...address, street: e.target.value })} />
          </Field>
          <Field label="City" className="sm:col-span-3">
            <input className={inputClass} required value={address.city} onChange={(e) => setAddress({ ...address, city: e.target.value })} />
          </Field>
          <Field label="State" className="sm:col-span-1">
            <input className={inputClass} required value={address.state} onChange={(e) => setAddress({ ...address, state: e.target.value })} />
          </Field>
          <Field label="ZIP code" className="sm:col-span-2">
            <input className={inputClass} required value={address.zip} onChange={(e) => setAddress({ ...address, zip: e.target.value })} />
          </Field>
        </div>
      </Card>

      <Card>
        <h2 className="mb-1 font-display text-2xl text-ink">Family members</h2>
        <p className="mb-4 text-sm text-ink-2">Start with yourself, then add your spouse and children.</p>
        <div className="space-y-6">
          {people.map((p, i) => (
            <fieldset key={i} className="border-t border-hairline pt-4 first:border-0 first:pt-0">
              <legend className="mb-3 text-[0.9375rem] font-medium text-ink">{i === 0 ? "You" : `Person ${i + 1}`}</legend>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="First name">
                  <input className={inputClass} required value={p.first} onChange={(e) => setPerson(i, "first", e.target.value)} />
                </Field>
                <Field label="Last name">
                  <input className={inputClass} required value={p.last} onChange={(e) => setPerson(i, "last", e.target.value)} />
                </Field>
                <Field label="Relation">
                  <RelationSelect value={p.relation} onChange={(v) => setPerson(i, "relation", v)} />
                </Field>
                <Field label="Birthday">
                  <input className={inputClass} type="date" required={i === 0} value={p.dob} onChange={(e) => setPerson(i, "dob", e.target.value)} />
                </Field>
                <Field label="Phone">
                  <input className={inputClass} type="tel" value={p.phone} onChange={(e) => setPerson(i, "phone", e.target.value)} />
                </Field>
                <Field label="Email">
                  {i === 0 ? (
                    <input className={inputClass} type="email" value={email} readOnly />
                  ) : (
                    <input className={inputClass} type="email" value={p.email} onChange={(e) => setPerson(i, "email", e.target.value)} />
                  )}
                </Field>
              </div>
              {i > 0 && (
                <button type="button" className={`${linkButton} mt-3`} onClick={() => setPeople(people.filter((_, j) => j !== i))}>
                  Remove
                </button>
              )}
            </fieldset>
          ))}
          <button
            type="button"
            className={linkButton}
            onClick={() => setPeople([...people, { ...blank(), last: people[0].last }])}
          >
            + Add a family member
          </button>
        </div>
      </Card>

      {error && <Notice tone="error">{error}</Notice>}
      <button type="submit" disabled={busy} className={primaryButton}>
        Send to the church
      </button>
    </form>
  );
}
