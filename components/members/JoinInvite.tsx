"use client";

import { useState } from "react";
import { api } from "@/lib/members/firebaseClient";
import { Card, Field, inputClass, Notice, primaryButton, RELATION_LABELS, RelationSelect } from "./ui";

type Listed = { id: string; first: string; last: string; needsApproval: boolean };

export default function JoinInvite({ token, people }: { token: string; people: Listed[] }) {
  const [who, setWho] = useState(people.find((p) => !p.needsApproval)?.id ?? "new");
  const [form, setForm] = useState({ first: "", last: people[0]?.last ?? "", relation: "", dob: "", phone: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [requested, setRequested] = useState(false);
  const set = (f: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [f]: e.target.value });

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const { outcome } = await api<{ outcome: "joined" | "requested" }>(
        "/api/member/invites",
        "POST",
        who === "new" ? { token, add: form } : { token, personId: who },
      );
      if (outcome === "requested") {
        setRequested(true);
        setBusy(false);
      } else {
        window.location.assign("/family");
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't join.");
      setBusy(false);
    }
  }

  if (requested) {
    return (
      <Notice>
        Your request was sent to your family&apos;s account holder. Once they approve it, you&apos;ll see your family
        here.
      </Notice>
    );
  }

  return (
    <Card>
      <form onSubmit={submit} className="space-y-6">
        <fieldset className="space-y-2">
          <legend className="mb-2 text-[0.9375rem] font-medium text-ink">Which one is you?</legend>
          {people.map((p) => (
            <label key={p.id} className="flex items-center gap-3 text-[0.9375rem] text-ink">
              <input type="radio" name="who" checked={who === p.id} onChange={() => setWho(p.id)} className="accent-accent" />
              {p.first} {p.last}
              {p.needsApproval && <span className="text-sm text-ink-3">(the family&apos;s account holder approves this)</span>}
            </label>
          ))}
          <label className="flex items-center gap-3 text-[0.9375rem] text-ink">
            <input type="radio" name="who" checked={who === "new"} onChange={() => setWho("new")} className="accent-accent" />
            I&apos;m not listed
          </label>
        </fieldset>

        {who === "new" && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="First name">
              <input className={inputClass} required value={form.first} onChange={set("first")} />
            </Field>
            <Field label="Last name">
              <input className={inputClass} required value={form.last} onChange={set("last")} />
            </Field>
            <Field label="Relation to the head of family">
              <RelationSelect
                value={form.relation}
                onChange={(relation) => setForm({ ...form, relation })}
                options={Object.keys(RELATION_LABELS).filter((r) => r !== "head" && r !== "spouse")}
              />
            </Field>
            <Field label="Birthday">
              <input className={inputClass} type="date" required value={form.dob} onChange={set("dob")} />
            </Field>
            <Field label="Phone (optional)">
              <input className={inputClass} type="tel" value={form.phone} onChange={set("phone")} />
            </Field>
          </div>
        )}

        {error && <Notice tone="error">{error}</Notice>}
        <button type="submit" disabled={busy} className={primaryButton}>
          {people.find((p) => p.id === who)?.needsApproval ? "Send request" : "Join family"}
        </button>
      </form>
    </Card>
  );
}
