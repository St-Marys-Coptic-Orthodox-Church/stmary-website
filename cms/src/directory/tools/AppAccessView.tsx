/**
 * App access (admins only): keys that let other church apps read part of the directory and
 * suggest corrections, through the server's directory API (mcp/src/directoryApi.ts). Like the
 * text sender devices, a key is shown once and only its SHA-256 is saved, as the document id.
 */
import React, { useState } from "react";
import { deleteDoc, doc, getFirestore, serverTimestamp, setDoc, type Timestamp } from "firebase/firestore";
import { useLive, useMe } from "./data";
import { day, newKey, sha256 } from "./TextDevices";
import { Btn, Empty, inputClass, Note, Page, Panel, phoneFull, tap, useRun } from "./ui";

const KEYS = "directoryApiKeys";
/** The CMS's main address: Hosting sends /directory-api/* there to the server. Other addresses don't. */
const API = "https://admin-stmarychicago.web.app/directory-api";

type Scope = "deacons" | "everyone";
type AppKey = {
    id: string; name: string; scope: Scope; fields: string[]; canRequest: boolean;
    createdBy: string; createdAt?: Timestamp; lastUsedAt?: Timestamp;
};

/** In display order: Everyone first, as the recommended choice. */
const SCOPE_ORDER: Scope[] = ["everyone", "deacons"];
const SCOPES: Record<Scope, { label: string; about: string; recommended?: string }> = {
    everyone: { label: "Everyone", about: "All people in the directory, including children.", recommended: "Best for most apps." },
    deacons: { label: "Deacons only", about: "Only people who have a deacon rank, chanters and up (may include children). Not the whole parish." },
};

type FieldDef = { id: string; name: string; about: string; example: string };
type FieldGroup = { title: string; fields: FieldDef[] };
const FIELD_GROUPS: FieldGroup[] = [
    { title: "Contact", fields: [
        { id: "phone", name: "Phone", about: "Their phone number.", example: "(312) 555-0142" },
        { id: "email", name: "Email", about: "Their email address.", example: "mary.example@example.com" },
        { id: "address", name: "Address", about: "Their home address.", example: "123 Example St, Chicago, IL 60601" },
    ] },
    { title: "Personal", fields: [
        { id: "birthday", name: "Birthday", about: "Their date of birth.", example: "March 14" },
        { id: "relation", name: "Relationship", about: "Their place in the family: head, spouse, son and so on.", example: "Daughter" },
    ] },
    { title: "Church", fields: [
        { id: "rank", name: "Deacon rank", about: "Chanter, reader, subdeacon and so on.", example: "Subdeacon" },
        { id: "parish", name: "Sunday church", about: "Which church they attend on Sundays.", example: "St. Example Church" },
    ] },
];
const ALL_FIELDS = FIELD_GROUPS.flatMap(g => g.fields);
const fieldLabels = (fields: string[]) => ALL_FIELDS.filter(f => fields.includes(f.id)).map(f => f.name);
const NEVER = "Visits, engagement levels and unlisted families’ addresses are never shared.";
const DEACON_HINT = "Sees only deacons; may be too few for apps that need everyone";

const text = "text-text-primary dark:text-text-primary-dark";
const muted = "text-text-secondary dark:text-text-secondary-dark";
const line = "border-black/[0.12] dark:border-white/[0.12]";
const box = `rounded-lg border ${line} bg-surface-100 dark:bg-surface-900 p-3`;
const chip = "inline-flex items-center rounded-full border px-2 py-0.5 text-xs break-words max-w-full";
const neutralChip = `${chip} ${line} bg-surface-100 dark:bg-surface-900 ${text}`;
const greenChip = `${chip} border-green-400 dark:border-green-700 bg-green-100 dark:bg-green-900/40 text-green-900 dark:text-green-200`;
const amberChip =`${chip} border-amber-400 dark:border-amber-600 bg-amber-100 dark:bg-amber-900/40 text-amber-900 dark:text-amber-200`;

const ScopeBadge = ({ scope }: { scope: Scope }) => scope === "deacons"
    ? <span className={amberChip} title={DEACON_HINT}>⚠ Deacons only</span>
    : <span className={neutralChip}>Everyone</span>;

export function AppAccessView() {
    const keys = useLive<AppKey>(KEYS);
    const run = useRun();
    const [shown, setShown] = useState<{ name: string; secret: string; canRequest: boolean } | null>(null);

    const remove = (k: AppKey) => window.confirm(`Remove the key for ${k.name}? The app stops working at once. Corrections it already sent stay for review.`)
        && run(() => deleteDoc(doc(getFirestore(), KEYS, k.id)), "Removed");

    return <Page title="App access" sub="Let other church apps read part of the directory and suggest corrections. Apps never change it themselves.">
        {keys.error ? <Empty>Couldn’t load the keys: {keys.error}</Empty> : <Panel title="Apps that have a key">
            {keys.docs.length === 0 ? <p className={`text-sm ${muted}`}>No apps have a key yet. Create one below.</p>
                : <ul className="flex flex-col divide-y divide-surface-200 dark:divide-surface-700">
                    {keys.docs.map(k => <li key={k.id} className="py-3 flex flex-wrap items-start justify-between gap-3 min-w-0">
                        <div className="flex flex-col gap-1.5 min-w-0 flex-1">
                            <b className={`break-words ${text}`}>{k.name}</b>
                            <div className="flex flex-wrap gap-1.5">
                                <ScopeBadge scope={k.scope}/>
                                <span className={neutralChip}>{k.canRequest ? "Can suggest corrections" : "Read only"}</span>
                            </div>
                            {k.scope === "deacons" && <Note>{DEACON_HINT}.</Note>}
                            <div className="flex flex-wrap gap-1.5">
                                {["Names", ...fieldLabels(k.fields)].map(f => <span key={f} className={neutralChip}>{f}</span>)}
                            </div>
                            <Note>Added by {k.createdBy}, {day(k.createdAt)} · last used {day(k.lastUsedAt)}</Note>
                        </div>
                        <Btn danger onClick={() => remove(k)}>Remove</Btn>
                    </li>)}
                </ul>}
        </Panel>}
        {shown ? <NewKey {...shown} onDone={() => setShown(null)}/> : <AddKey onAdded={setShown}/>}
    </Page>;
}

const Step = ({ n, title, children }: { n: number; title: string; children: React.ReactNode }) =>
    <section className="flex flex-col gap-3 min-w-0" aria-labelledby={`step-${n}`}>
        <h3 id={`step-${n}`} className={`flex items-center gap-3 text-lg font-medium ${text}`}>
            <span aria-hidden className="flex-none grid place-items-center size-8 rounded-full bg-primary dark:bg-primary text-white dark:text-white text-base">{n}</span>
            <span><span className="sr-only">Step {n}: </span>{title}</span>
        </h3>
        {children}
    </section>;

function AddKey({ onAdded }: { onAdded: (k: { name: string; secret: string; canRequest: boolean }) => void }) {
    const me = useMe();
    const run = useRun();
    const [name, setName] = useState("");
    const [scope, setScope] = useState<Scope | null>(null);
    const [fields, setFields] = useState<string[]>([]);
    const [canRequest, setCanRequest] = useState(false);
    const [busy, setBusy] = useState(false);
    const ready = !!name.trim() && scope !== null;

    const add = async () => {
        if (busy) return;
        setBusy(true);
        await run(async () => {
            if (!name.trim()) throw new Error("Name the app, e.g. Deacons app.");
            if (!scope) throw new Error("Choose who the app sees.");
            const key = newKey();
            await setDoc(doc(getFirestore(), KEYS, await sha256(key)),
                { name: name.trim(), scope, fields, canRequest, createdBy: me.email, createdAt: serverTimestamp() });
            onAdded({ name: name.trim(), secret: key, canRequest });
        });
        setBusy(false);
    };

    const card = (on: boolean) => `relative flex flex-col gap-1 rounded-xl border-2 p-4 text-sm cursor-pointer ${tap} `
        + "has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-primary dark:has-[:focus-visible]:ring-primary "
        + (on ? "border-primary dark:border-primary bg-surface-100 dark:bg-surface-900"
            : `${line} bg-surface-accent-50 dark:bg-surface-800 hover:bg-surface-100 dark:hover:bg-surface-900`);
    const labels = fieldLabels(fields);

    return <Panel title="Add an app">
        <Note>Give each app its own key, with only what it needs.</Note>
        <form className="flex flex-col gap-7" onSubmit={e => { e.preventDefault(); add(); }}>
            <Step n={1} title="Name the app">
                <input className={`${inputClass} ${phoneFull} ${text} sm:w-96`} value={name} placeholder="e.g. Deacons app" aria-label="App name"
                       maxLength={100} onChange={e => setName(e.target.value)}/>
            </Step>

            <Step n={2} title="Choose who it sees">
                <Note>Only “Everyone” shows the whole parish.</Note>
                <div role="radiogroup" aria-labelledby="step-2" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    {SCOPE_ORDER.map(s => <label key={s} className={card(scope === s)}>
                        <input type="radio" name="scope" value={s} checked={scope === s} onChange={() => setScope(s)} className="sr-only"/>
                        <span className={`flex flex-wrap items-center gap-2 text-base font-medium ${text}`}>
                            <span aria-hidden className={`grid place-items-center size-6 flex-none rounded-full border-2 ${scope === s
                                ? "border-primary dark:border-primary bg-primary dark:bg-primary text-white dark:text-white" : line}`}>{scope === s ? "✓" : ""}</span>
                            {SCOPES[s].label}
                            {SCOPES[s].recommended && <span className={greenChip}>Recommended</span>}
                            {scope === s && <span className={`ml-auto text-xs ${muted}`}>Selected</span>}
                        </span>
                        {SCOPES[s].recommended && <span className={`break-words font-medium ${text}`}>{SCOPES[s].recommended}</span>}
                        <span className={`break-words ${muted}`}>{SCOPES[s].about}</span>
                    </label>)}
                    <label aria-disabled="true" className={`flex flex-col gap-1 rounded-xl border-2 border-dashed p-4 text-sm opacity-60 cursor-not-allowed ${line}`}>
                        <input type="radio" name="scope" disabled className="sr-only"/>
                        <span className={`text-base font-medium ${text}`}>A specific group: coming later</span>
                        <span className={muted}>Not available yet.</span>
                    </label>
                </div>
            </Step>

            <Step n={3} title="Pick what it sees">
                <Note>Names are always included. Unlisted families’ addresses are never shared.</Note>
                <div className="flex flex-wrap gap-2">
                    <Btn ghost type="button" onClick={() => setFields(ALL_FIELDS.map(f => f.id))}>Select all</Btn>
                    <Btn ghost type="button" onClick={() => setFields([])}>Select none</Btn>
                </div>
                {FIELD_GROUPS.map(g => <fieldset key={g.title} className="flex flex-col gap-2 min-w-0">
                    <legend className={`mb-2 text-xs font-semibold uppercase tracking-wide ${muted}`}>{g.title}</legend>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                        {g.fields.map(f => <Check key={f.id} label={f.name} about={f.about} example={f.example} checked={fields.includes(f.id)}
                                                  onChange={on => setFields(on ? [...fields, f.id] : fields.filter(x => x !== f.id))}/>)}
                    </div>
                </fieldset>)}
                <Check label="Can suggest corrections, which wait in Change requests" checked={canRequest} onChange={setCanRequest}
                       about="Leave this off for an app that only reads. Nothing changes until you approve it."/>
            </Step>

            <Step n={4} title="Check and create">
                <dl className={`${box} grid grid-cols-1 sm:grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm ${text}`}>
                    <dt className={muted}>App name</dt><dd className="break-words">{name.trim() || "Not named yet"}</dd>
                    <dt className={muted}>Who it sees</dt><dd>{scope ? `${SCOPES[scope].label}: ${SCOPES[scope].about}` : "Not chosen yet"}</dd>
                    <dt className={muted}>What it sees</dt><dd>{["Names", ...labels].join(", ")}</dd>
                    <dt className={muted}>Changes</dt><dd>{canRequest ? "Can suggest corrections (you review them first)" : "Read only"}</dd>
                </dl>
                <Note>{NEVER}</Note>
                <div className="flex flex-wrap items-center gap-3">
                    <Btn type="submit" small={false} disabled={busy || !ready}>Create key</Btn>
                    {!ready && <Note>Name the app and choose who it sees first.</Note>}
                </div>
            </Step>
        </form>
    </Panel>;
}

const Check = ({ label, about, example, checked, onChange }: {
    label: string; about?: string; example?: string; checked: boolean; onChange: (on: boolean) => void;
}) =>
    <label className={`flex items-start gap-2 text-sm rounded-lg border p-2 cursor-pointer ${line} ${tap}`}>
        <input type="checkbox" className="mt-1 size-4 flex-none" checked={checked} onChange={e => onChange(e.target.checked)}/>
        <span className="flex flex-col min-w-0">
            <span className={`font-medium break-words ${text}`}>{label}</span>
            {about && <span className={`text-xs break-words ${muted}`}>{about}</span>}
            {example && <span className={`text-xs break-words ${muted}`}>Example: {example}</span>}
        </span>
    </label>;

function NewKey({ name, secret, canRequest, onDone }: { name: string; secret: string; canRequest: boolean; onDone: () => void }) {
    const run = useRun();
    const [saved, setSaved] = useState(false);
    return <Panel title={`Key for ${name}`}>
        <Step n={5} title="Copy the key">
            <div role="alert" className="rounded-lg border-2 border-amber-400 dark:border-amber-600 bg-amber-50 dark:bg-amber-900/30 p-3 text-amber-900 dark:text-amber-100">
                <p className="text-base font-semibold">⚠ Copy this key now. It’s shown only once.</p>
                <p className="text-sm mt-1">Anyone with it can read what this app reads, so keep it in the app’s server settings,
                    never in a web page or a phone app.</p>
            </div>
            <code className={`${box} block break-all font-mono text-sm ${text}`}>{secret}</code>
            <div><Btn small={false} onClick={() => run(() => navigator.clipboard.writeText(secret), "Copied")}>Copy key</Btn></div>
            <Check label="I’ve saved this key" checked={saved} onChange={setSaved}/>
            <div><Btn ghost disabled={!saved} onClick={onDone}>Done</Btn></div>
            <Note>To replace a key later: remove it in the list above and create a new one. The old key stops working at once.</Note>
        </Step>
        <Note>For whoever builds the app:</Note>
        <pre className={`text-xs whitespace-pre-wrap break-words rounded bg-surface-100 dark:bg-surface-900 p-2 ${text}`}>{`Authorization: Bearer <key>

GET ${API}/people
  → { "people": [{ "familyId", "personId", "first", "last", "nickname", ... }] }`}{canRequest ? `

POST ${API}/requests
Content-Type: application/json
  { "familyId": "...", "personId": "...", "reportedBy": "who noticed it", "note": "optional",
    "changes": { "phone": "630-555-0100" } }
  → { "id", "status": "pending" }
  changes can have phone, email, or a whole address (street, city, state and zip).
  A blank phone or email asks to remove it.

GET ${API}/requests/<id>
  → { "id", "status": "pending" | "approved" | "rejected", "reason" }` : ""}</pre>
    </Panel>;
}
