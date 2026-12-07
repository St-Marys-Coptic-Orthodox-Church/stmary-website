"use client";

import { useState } from "react";
import { api } from "@/lib/members/firebaseClient";
import type { MemberFamily, MemberPerson } from "@/lib/members/logic";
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

type Request = { id: string; first: string; last: string; email: string };
type PersonDraft = Pick<MemberPerson, "first" | "last" | "dob" | "phone" | "email">;
type NewChild = { first: string; last: string; relation: string; dob: string };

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
  initialRequests: Request[];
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
            {family.canManage && (
              <button type="button" className={secondaryButton} onClick={() => setEditing(true)}>
                Edit
              </button>
            )}
          </div>
          <ul className="divide-y divide-hairline">
            {family.people.map((p) => (
              <li key={p.id} className="py-4">
                <p className="text-[0.9375rem] font-medium text-ink">
                  {p.first} {p.last}
                  {p.me && <span className="ms-2 text-xs font-normal text-ink-3">(you)</span>}
                </p>
                <p className="mt-0.5 text-sm text-ink-2">
                  {[RELATION_LABELS[p.relation] ?? p.relation, formatBirthday(p.dob), p.phone, p.email]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              </li>
            ))}
          </ul>
          {!family.canManage && (
            <p className="mt-4 text-sm text-ink-3">
              The head of your family or their spouse can update these details. To change anything else, contact the
              church office.
            </p>
          )}
        </Card>
      )}

      {family.canManage && !editing && (
        <>
          <Invite />
          <JoinRequests initial={initialRequests} family={family} onFamily={setFamily} />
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
  const [addr, setAddr] = useState({ street: family.street, city: family.city, state: family.state, zip: family.zip });
  const [people, setPeople] = useState<Record<string, PersonDraft>>(() =>
    Object.fromEntries(family.people.map((p) => [p.id, { first: p.first, last: p.last, dob: p.dob, phone: p.phone, email: p.email }])),
  );
  const [children, setChildren] = useState<NewChild[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const setPerson = (id: string, field: keyof PersonDraft, value: string) =>
    setPeople((all) => ({ ...all, [id]: { ...all[id], [field]: value } }));

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    // Send only what changed.
    const changed = family.people
      .map((p) => {
        const d = people[p.id];
        const fields = (p.adult ? ["phone", "email"] : ["first", "last", "dob", "phone", "email"]) as (keyof PersonDraft)[];
        const diff = Object.fromEntries(fields.filter((f) => d[f] !== p[f]).map((f) => [f, d[f]]));
        return Object.keys(diff).length ? { id: p.id, ...diff } : null;
      })
      .filter(Boolean);
    try {
      const { family: next } = await api<{ family: MemberFamily }>("/api/member/family", "PATCH", {
        address: addr,
        people: changed,
        addChildren: children,
      });
      onSaved(next);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save.");
    }
    setBusy(false);
  }

  return (
    <form onSubmit={save} className="space-y-8">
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

      <Card>
        <h2 className="mb-4 font-display text-2xl text-ink">People</h2>
        <div className="space-y-6">
          {family.people.map((p) => {
            const d = people[p.id];
            return (
              <fieldset key={p.id} className="border-t border-hairline pt-4 first:border-0 first:pt-0">
                <legend className="mb-3 text-[0.9375rem] font-medium text-ink">
                  {p.first} {p.last} <span className="font-normal text-ink-3">· {RELATION_LABELS[p.relation] ?? p.relation}</span>
                </legend>
                <div className="grid gap-4 sm:grid-cols-2">
                  {!p.adult && (
                    <>
                      <Field label="First name">
                        <input className={inputClass} required value={d.first} onChange={(e) => setPerson(p.id, "first", e.target.value)} />
                      </Field>
                      <Field label="Last name">
                        <input className={inputClass} required value={d.last} onChange={(e) => setPerson(p.id, "last", e.target.value)} />
                      </Field>
                      <Field label="Birthday">
                        {d.dob.startsWith("--") ? (
                          <input className={inputClass} type="date" onChange={(e) => setPerson(p.id, "dob", e.target.value)} />
                        ) : (
                          <input className={inputClass} type="date" value={d.dob} onChange={(e) => setPerson(p.id, "dob", e.target.value)} />
                        )}
                      </Field>
                    </>
                  )}
                  <Field label="Phone">
                    <input className={inputClass} type="tel" value={d.phone} onChange={(e) => setPerson(p.id, "phone", e.target.value)} />
                  </Field>
                  <Field label="Email">
                    <input className={inputClass} type="email" value={d.email} onChange={(e) => setPerson(p.id, "email", e.target.value)} />
                  </Field>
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
          <button
            type="button"
            className={linkButton}
            onClick={() => setChildren([...children, { first: "", last: family.people[0]?.last ?? "", relation: "", dob: "" }])}
          >
            + Add a child
          </button>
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
              Expires {new Date(link.expiresAt).toLocaleDateString("en-US", { month: "long", day: "numeric" })}.
            </span>
          </div>
        </div>
      ) : (
        <button type="button" className={secondaryButton} disabled={busy} onClick={create}>
          Create invite link
        </button>
      )}
      {error && <div className="mt-3"><Notice tone="error">{error}</Notice></div>}
    </Card>
  );
}

function JoinRequests({
  initial,
  family,
  onFamily,
}: {
  initial: Request[];
  family: MemberFamily;
  onFamily: (f: MemberFamily) => void;
}) {
  const [requests, setRequests] = useState(initial);
  const [error, setError] = useState("");
  if (requests.length === 0) return null;
  const claimable = family.people.filter((p) => p.adult && !p.linked);

  async function decide(id: string, decision: Record<string, unknown>) {
    setError("");
    try {
      await api("/api/member/join-requests", "POST", { id, ...decision });
      setRequests((all) => all.filter((r) => r.id !== id));
      if (decision.approve) {
        const { family: next } = await api<{ family: MemberFamily }>("/api/member/family", "GET");
        onFamily(next);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save.");
    }
  }

  return (
    <Card>
      <h2 className="font-display text-2xl text-ink">Requests to join your family</h2>
      <ul className="mt-4 divide-y divide-hairline">
        {requests.map((r) => (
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
  request: Request;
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
            <RelationSelect value={relation} onChange={setRelation} options={Object.keys(RELATION_LABELS).filter((r) => r !== "head")} />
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
