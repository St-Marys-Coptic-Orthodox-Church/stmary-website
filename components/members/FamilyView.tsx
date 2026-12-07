"use client";

import { useState } from "react";
import { api } from "@/lib/members/firebaseClient";
import type { MemberFamily, MemberPerson } from "@/lib/members/logic";
import type { OwnerRequests } from "@/lib/members/store";
import SignOutButton from "./SignOutButton";
import {
  Card,
  Field,
  inputClass,
  linkButton,
  Notice,
  primaryButton,
  RELATION_LABELS,
  RelationSelect,
  secondaryButton,
} from "./ui";

type EditableField = "first" | "last" | "nickname" | "copticName" | "dob" | "phone" | "email" | "occupation" | "interests";
type PersonDraft = Pick<MemberPerson, EditableField>;
type NewChild = { first: string; last: string; relation: string; dob: string };

const ADULT_FIELDS: EditableField[] = ["first", "last", "nickname", "copticName", "dob", "phone", "email", "occupation", "interests"];
const CHILD_FIELDS: EditableField[] = ["first", "last", "nickname", "copticName", "dob"];
const LABELS: Record<EditableField, string> = {
  first: "First name",
  last: "Last name",
  nickname: "Nickname",
  copticName: "Coptic name",
  dob: "Birthday",
  phone: "Phone",
  email: "Email",
  occupation: "Occupation",
  interests: "Interests",
};

function formatBirthday(dob: string) {
  if (!dob) return "";
  if (dob.startsWith("--")) {
    const [m, d] = dob.slice(2).split("-").map(Number);
    return new Date(2000, m - 1, d).toLocaleDateString("en-US", { month: "long", day: "numeric" });
  }
  return new Date(`${dob}T12:00:00`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
}

export default function FamilyView({
  initialFamily,
  initialRequests,
}: {
  initialFamily: MemberFamily;
  initialRequests: OwnerRequests;
}) {
  const [family, setFamily] = useState(initialFamily);
  const [editing, setEditing] = useState(false);
  const [message, setMessage] = useState<{ tone: "info" | "error"; text: string } | null>(null);
  const address = [family.street, [family.city, family.state].filter(Boolean).join(", "), family.zip]
    .filter(Boolean)
    .join(" ");

  return (
    <div className="space-y-8">
      {message && <Notice tone={message.tone}>{message.text}</Notice>}

      {editing ? (
        <EditFamily
          family={family}
          onCancel={() => setEditing(false)}
          onSaved={(next) => {
            setFamily(next);
            setEditing(false);
            setMessage({ tone: "info", text: "Saved. Thank you for keeping your family's details up to date." });
          }}
        />
      ) : (
        <Card>
          <div className="mb-6 flex items-start justify-between gap-4">
            <div>
              <h2 className="font-display text-2xl text-ink">Household</h2>
              <p className="mt-1 text-[0.9375rem] text-ink-2">{address || "No address on file"}</p>
            </div>
            <button type="button" className={secondaryButton} onClick={() => setEditing(true)}>
              {family.isOwner ? "Edit" : "Edit my details"}
            </button>
          </div>
          <ul className="divide-y divide-hairline">
            {family.people.map((p) => (
              <li key={p.id} className="py-4">
                <p className="text-[0.9375rem] font-medium text-ink">
                  {p.first} {p.last}
                  {p.me && <span className="ms-2 text-xs font-normal text-ink-3">(you)</span>}
                  {p.owner && <span className="ms-2 text-xs font-normal text-ink-3">account holder</span>}
                </p>
                <p className="mt-0.5 text-sm text-ink-2">
                  {[RELATION_LABELS[p.relation] ?? p.relation, formatBirthday(p.dob), p.phone, p.email]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              </li>
            ))}
          </ul>
          <p className="mt-4 text-sm text-ink-3">
            {family.isOwner
              ? "As the family's account holder, you can update the address, your own details, and anyone who hasn't signed in yet. Members who have signed in update their own."
              : "You can update your own details. The family's account holder updates the address and anyone who hasn't signed in yet."}
          </p>
        </Card>
      )}

      {family.isOwner && !editing && (
        <>
          <Invite />
          <Requests initial={initialRequests} family={family} onFamily={setFamily} />
        </>
      )}

      <SignOutButton />
    </div>
  );
}

function EditFamily({
  family,
  onCancel,
  onSaved,
}: {
  family: MemberFamily;
  onCancel: () => void;
  onSaved: (family: MemberFamily) => void;
}) {
  const editable = family.people.filter((p) => p.editable);
  const [addr, setAddr] = useState({ street: family.street, city: family.city, state: family.state, zip: family.zip });
  const [people, setPeople] = useState<Record<string, PersonDraft>>(() =>
    Object.fromEntries(editable.map((p) => [p.id, Object.fromEntries(ADULT_FIELDS.map((f) => [f, p[f]])) as PersonDraft])),
  );
  const [children, setChildren] = useState<NewChild[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const setPerson = (id: string, field: EditableField, value: string) =>
    setPeople((all) => ({ ...all, [id]: { ...all[id], [field]: value } }));

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    // Send only what changed.
    const changed = editable
      .map((p) => {
        const d = people[p.id];
        const diff = Object.fromEntries(ADULT_FIELDS.filter((f) => d[f] !== p[f]).map((f) => [f, d[f]]));
        return Object.keys(diff).length ? { id: p.id, ...diff } : null;
      })
      .filter(Boolean);
    try {
      const { family: next } = await api<{ family: MemberFamily }>("/api/member/family", "PATCH", {
        ...(family.isOwner ? { address: addr, addChildren: children } : {}),
        people: changed,
      });
      onSaved(next);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save.");
    }
    setBusy(false);
  }

  return (
    <form onSubmit={save} className="space-y-8">
      {family.isOwner && (
        <Card>
          <h2 className="mb-4 font-display text-2xl text-ink">Address</h2>
          <div className="grid gap-4 sm:grid-cols-6">
            <Field label="Street" className="sm:col-span-6">
              <input className={inputClass} value={addr.street} onChange={(e) => setAddr({ ...addr, street: e.target.value })} />
            </Field>
            <Field label="City" className="sm:col-span-3">
              <input className={inputClass} value={addr.city} onChange={(e) => setAddr({ ...addr, city: e.target.value })} />
            </Field>
            <Field label="State" className="sm:col-span-1">
              <input className={inputClass} value={addr.state} onChange={(e) => setAddr({ ...addr, state: e.target.value })} />
            </Field>
            <Field label="ZIP code" className="sm:col-span-2">
              <input className={inputClass} value={addr.zip} onChange={(e) => setAddr({ ...addr, zip: e.target.value })} />
            </Field>
          </div>
        </Card>
      )}

      <Card>
        <h2 className="mb-4 font-display text-2xl text-ink">{family.isOwner ? "People" : "Your details"}</h2>
        <div className="space-y-6">
          {editable.map((p) => {
            const d = people[p.id];
            return (
              <fieldset key={p.id} className="border-t border-hairline pt-4 first:border-0 first:pt-0">
                <legend className="mb-3 text-[0.9375rem] font-medium text-ink">
                  {p.first} {p.last} <span className="font-normal text-ink-3">· {RELATION_LABELS[p.relation] ?? p.relation}</span>
                </legend>
                <div className="grid gap-4 sm:grid-cols-2">
                  {(p.adult ? ADULT_FIELDS : CHILD_FIELDS).map((f) => (
                    <Field key={f} label={LABELS[f]}>
                      {f === "dob" ? (
                        <input
                          className={inputClass}
                          type="date"
                          value={d.dob.startsWith("--") ? "" : d.dob}
                          onChange={(e) => setPerson(p.id, "dob", e.target.value)}
                        />
                      ) : (
                        <input
                          className={inputClass}
                          type={f === "email" ? "email" : f === "phone" ? "tel" : "text"}
                          required={f === "first" || f === "last"}
                          value={d[f]}
                          onChange={(e) => setPerson(p.id, f, e.target.value)}
                        />
                      )}
                    </Field>
                  ))}
                </div>
              </fieldset>
            );
          })}

          {children.map((c, i) => (
            <fieldset key={i} className="border-t border-hairline pt-4">
              <legend className="mb-3 text-[0.9375rem] font-medium text-ink">New child</legend>
              <div className="grid gap-4 sm:grid-cols-2">
                {(["first", "last"] as const).map((f) => (
                  <Field key={f} label={f === "first" ? "First name" : "Last name"}>
                    <input
                      className={inputClass}
                      required
                      value={c[f]}
                      onChange={(e) => setChildren(children.map((x, j) => (j === i ? { ...x, [f]: e.target.value } : x)))}
                    />
                  </Field>
                ))}
                <Field label="Relation">
                  <RelationSelect
                    value={c.relation}
                    options={["son", "daughter", "grandson", "granddaughter", "ward"]}
                    onChange={(v) => setChildren(children.map((x, j) => (j === i ? { ...x, relation: v } : x)))}
                  />
                </Field>
                <Field label="Birthday">
                  <input
                    className={inputClass}
                    type="date"
                    required
                    value={c.dob}
                    onChange={(e) => setChildren(children.map((x, j) => (j === i ? { ...x, dob: e.target.value } : x)))}
                  />
                </Field>
              </div>
              <button type="button" className={`${linkButton} mt-3`} onClick={() => setChildren(children.filter((_, j) => j !== i))}>
                Remove
              </button>
            </fieldset>
          ))}
          {family.isOwner && (
            <button
              type="button"
              className={linkButton}
              onClick={() => setChildren([...children, { first: "", last: family.people[0]?.last ?? "", relation: "", dob: "" }])}
            >
              + Add a child
            </button>
          )}
        </div>
      </Card>

      {error && <Notice tone="error">{error}</Notice>}
      <div className="flex gap-3">
        <button type="submit" disabled={busy} className={primaryButton}>
          Save changes
        </button>
        <button type="button" onClick={onCancel} className={secondaryButton}>
          Cancel
        </button>
      </div>
    </form>
  );
}

function Invite() {
  const [link, setLink] = useState<{ url: string; expiresAt: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);

  async function create() {
    setBusy(true);
    setError("");
    try {
      const { path, expiresAt } = await api<{ path: string; expiresAt: string }>("/api/member/invites", "POST", {});
      setLink({ url: `${window.location.origin}${path}`, expiresAt });
      setCopied(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't create a link.");
    }
    setBusy(false);
  }

  return (
    <Card>
      <h2 className="font-display text-2xl text-ink">Invite a family member</h2>
      <p className="mt-1 mb-4 text-[0.9375rem] text-ink-2">
        For an adult in your family (18 or over) who wants their own sign-in. Send them the link; it works once.
      </p>
      {link ? (
        <div className="space-y-3">
          <input className={inputClass} readOnly value={link.url} onFocus={(e) => e.target.select()} aria-label="Invite link" />
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              className={secondaryButton}
              onClick={async () => {
                await navigator.clipboard.writeText(link.url).catch(() => {});
                setCopied(true);
              }}
            >
              {copied ? "Copied" : "Copy link"}
            </button>
            <span className="text-sm text-ink-3">
              Works once, until {new Date(link.expiresAt).toLocaleString("en-US", { weekday: "long", hour: "numeric", minute: "2-digit" })}.
            </span>
          </div>
        </div>
      ) : (
        <button type="button" className={secondaryButton} disabled={busy} onClick={create}>
          Create invite link
        </button>
      )}
      {error && (
        <div className="mt-3">
          <Notice tone="error">{error}</Notice>
        </div>
      )}
    </Card>
  );
}

function Requests({
  initial,
  family,
  onFamily,
}: {
  initial: OwnerRequests;
  family: MemberFamily;
  onFamily: (f: MemberFamily) => void;
}) {
  const [requests, setRequests] = useState(initial);
  const [error, setError] = useState("");
  if (requests.join.length === 0 && requests.transfer.length === 0 && requests.nameMatch.length === 0) return null;
  // Join requests link to anyone unlinked except the head or spouse; those change hands by transfer.
  const claimable = family.people.filter((p) => p.adult && !p.linked && p.relation !== "head" && p.relation !== "spouse");

  // ownerChanges: approving makes someone else the account holder.
  async function decide(id: string, decision: Record<string, unknown>, ownerChanges = false) {
    setError("");
    try {
      await api("/api/member/join-requests", "POST", { id, ...decision });
      setRequests((all) => ({
        join: all.join.filter((r) => r.id !== id),
        transfer: all.transfer.filter((r) => r.id !== id),
        nameMatch: all.nameMatch.filter((r) => r.id !== id),
      }));
      if (decision.approve) {
        // After approving a transfer this member is no longer the owner; reload to show that.
        if (decision.kind === "transfer" || ownerChanges) return window.location.reload();
        const { family: next } = await api<{ family: MemberFamily }>("/api/member/family", "GET");
        onFamily(next);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save.");
    }
  }

  return (
    <Card>
      <h2 className="font-display text-2xl text-ink">Requests waiting for you</h2>
      <ul className="mt-4 divide-y divide-hairline">
        {requests.transfer.map((r) => (
          <li key={r.id} className="py-4">
            <p className="text-[0.9375rem] text-ink">
              <span className="font-medium">{r.email}</span> says they are {r.personName || "a listed person"}. If you
              approve, they&apos;ll be linked to {r.personName || "that person"} and become the family&apos;s account
              holder; you&apos;ll stay in the family as a member.
            </p>
            <div className="mt-3 flex gap-3">
              <button type="button" className={primaryButton} onClick={() => decide(r.id, { kind: "transfer", approve: true })}>
                Approve
              </button>
              <button type="button" className={secondaryButton} onClick={() => decide(r.id, { kind: "transfer", approve: false })}>
                Decline
              </button>
            </div>
          </li>
        ))}
        {requests.nameMatch.map((r) => (
          <li key={r.id} className="py-4">
            <p className="text-[0.9375rem] text-ink">
              <span className="font-medium">{r.name}</span> signed in and says they&apos;re {r.personName} in your
              family. Is this them? <span className="text-ink-3">({r.email})</span>
            </p>
            {r.transfer && (
              <p className="mt-1 text-sm text-ink-2">
                If you approve, they&apos;ll be linked to {r.personName} and become the family&apos;s account holder;
                you&apos;ll stay in the family as a member.
              </p>
            )}
            <div className="mt-3 flex gap-3">
              <button
                type="button"
                className={primaryButton}
                onClick={() => decide(r.id, { kind: "name-match", approve: true }, r.transfer)}
              >
                Approve
              </button>
              <button type="button" className={secondaryButton} onClick={() => decide(r.id, { kind: "name-match", approve: false })}>
                Decline
              </button>
            </div>
          </li>
        ))}
        {requests.join.map((r) => (
          <RequestRow key={r.id} request={r} claimable={claimable} onDecide={(d) => decide(r.id, d)} />
        ))}
      </ul>
      {error && <Notice tone="error">{error}</Notice>}
    </Card>
  );
}

function RequestRow({
  request,
  claimable,
  onDecide,
}: {
  request: OwnerRequests["join"][number];
  claimable: MemberPerson[];
  onDecide: (decision: Record<string, unknown>) => void;
}) {
  const [who, setWho] = useState(claimable[0]?.id ?? "new");
  const [relation, setRelation] = useState("");
  return (
    <li className="py-4">
      <p className="text-[0.9375rem] font-medium text-ink">
        {request.first} {request.last} <span className="font-normal text-ink-3">· {request.email}</span>
      </p>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <Field label="This is">
          <select className={inputClass} value={who} onChange={(e) => setWho(e.target.value)}>
            {claimable.map((p) => (
              <option key={p.id} value={p.id}>
                {p.first} {p.last}
              </option>
            ))}
            <option value="new">Someone not listed yet</option>
          </select>
        </Field>
        {who === "new" && (
          <Field label="Relation to the head of family">
            <RelationSelect
              value={relation}
              onChange={setRelation}
              options={Object.keys(RELATION_LABELS).filter((r) => r !== "head" && r !== "spouse")}
            />
          </Field>
        )}
      </div>
      <div className="mt-3 flex gap-3">
        <button
          type="button"
          className={primaryButton}
          disabled={who === "new" && !relation}
          onClick={() => onDecide(who === "new" ? { approve: true, relation } : { approve: true, personId: who })}
        >
          Approve
        </button>
        <button type="button" className={secondaryButton} onClick={() => onDecide({ approve: false })}>
          Decline
        </button>
      </div>
    </li>
  );
}
