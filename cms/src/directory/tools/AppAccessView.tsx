/**
 * App access (admins only): keys that let other church apps read part of the directory and
 * suggest corrections, through the server's directory API (mcp/src/directoryApi.ts). Like the
 * text sender devices, a key is shown once and only its SHA-256 is saved, as the document id.
 */
import React, { useState } from "react";
import { deleteDoc, doc, getFirestore, serverTimestamp, setDoc, type Timestamp } from "firebase/firestore";
import { useLive, useMe } from "./data";
import { day, newKey, sha256 } from "./TextDevices";
import { Btn, Empty, inputClass, Note, Page, Panel, phoneFull, useRun } from "./ui";

const KEYS = "directoryApiKeys";
/** The CMS's main address: Hosting sends /directory-api/* there to the server. Other addresses don't. */
const API = "https://admin-stmarychicago.web.app/directory-api";

type Scope = "deacons" | "everyone";
type AppKey = {
    id: string; name: string; scope: Scope; fields: string[]; canRequest: boolean;
    createdBy: string; createdAt?: Timestamp; lastUsedAt?: Timestamp;
};

const SCOPES: Record<Scope, string> = { deacons: "Anyone with a deacon rank, chanter and up (may include children)", everyone: "Everyone, including children" };
const FIELDS: [string, string][] = [["phone", "Phone"], ["email", "Email"], ["address", "Address"], ["birthday", "Birthday"],
    ["rank", "Deacon rank"], ["parish", "Sunday church"]];
const fieldNames = (fields: string[]) => ["names", ...FIELDS.filter(([f]) => fields.includes(f)).map(([, label]) => label.toLowerCase())].join(", ");

export function AppAccessView() {
    const keys = useLive<AppKey>(KEYS);
    const run = useRun();
    const [shown, setShown] = useState<{ name: string; secret: string; canRequest: boolean } | null>(null);

    const remove = (k: AppKey) => window.confirm(`Remove the key for ${k.name}? The app stops working at once. Corrections it already sent stay for review.`)
        && run(() => deleteDoc(doc(getFirestore(), KEYS, k.id)), "Removed");

    return <Page title="App access" sub="Let other church apps read part of the directory and suggest corrections. Apps never change it themselves.">
        {keys.error && <Empty>Couldn’t load the keys: {keys.error}</Empty>}
        {keys.docs.length > 0 && <Panel title="Keys">
            <ul className="flex flex-col divide-y divide-surface-200 dark:divide-surface-700">
                {keys.docs.map(k => <li key={k.id} className="py-2 flex flex-wrap items-center justify-between gap-2">
                    <span className="flex flex-col">
                        <b>{k.name}</b>
                        <Note>{SCOPES[k.scope]}: {fieldNames(k.fields)}. {k.canRequest ? "Can suggest corrections." : "Read only."}</Note>
                        <Note>Added by {k.createdBy}, {day(k.createdAt)} · last used {day(k.lastUsedAt)}</Note>
                    </span>
                    <Btn danger onClick={() => remove(k)}>Remove</Btn>
                </li>)}
            </ul>
        </Panel>}
        {shown ? <NewKey {...shown} onDone={() => setShown(null)}/> : <AddKey onAdded={setShown}/>}
    </Page>;
}

function AddKey({ onAdded }: { onAdded: (k: { name: string; secret: string; canRequest: boolean }) => void }) {
    const me = useMe();
    const run = useRun();
    const [name, setName] = useState("");
    const [scope, setScope] = useState<Scope>("deacons");
    const [fields, setFields] = useState<string[]>([]);
    const [canRequest, setCanRequest] = useState(false);
    const [busy, setBusy] = useState(false);

    const add = async () => {
        setBusy(true);
        await run(async () => {
            if (!name.trim()) throw new Error("Name the app, e.g. Deacons app.");
            const key = newKey();
            await setDoc(doc(getFirestore(), KEYS, await sha256(key)),
                { name: name.trim(), scope, fields, canRequest, createdBy: me.email, createdAt: serverTimestamp() });
            onAdded({ name: name.trim(), secret: key, canRequest });
        });
        setBusy(false);
    };

    return <Panel title="Add an app">
        <Note>Give each app its own key, with only what it needs. To change an app’s access later, remove its key and add a new one.
            Visits, engagement levels and unlisted families’ addresses are never shared.</Note>
        <form className="flex flex-col items-start gap-4" onSubmit={e => { e.preventDefault(); add(); }}>
            <input className={inputClass + " " + phoneFull} value={name} placeholder="App name, e.g. Deacons app" aria-label="App name"
                   maxLength={100} onChange={e => setName(e.target.value)}/>
            <label className="flex flex-wrap items-center gap-2 text-sm">Who it sees
                <select className={inputClass + " max-w-full"} value={scope} onChange={e => setScope(e.target.value as Scope)}>
                    {Object.entries(SCOPES).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
                </select>
            </label>
            <fieldset className="flex flex-wrap gap-x-4 gap-y-2 text-sm">
                <legend className="mb-1">What it sees, besides names</legend>
                {FIELDS.map(([f, label]) => <Check key={f} label={label} checked={fields.includes(f)}
                                                  onChange={on => setFields(on ? [...fields, f] : fields.filter(x => x !== f))}/>)}
            </fieldset>
            <Check label="Can suggest corrections, which wait in Change requests" checked={canRequest} onChange={setCanRequest}/>
            <Btn type="submit" disabled={busy}>Create key</Btn>
        </form>
    </Panel>;
}

const Check = ({ label, checked, onChange }: { label: string; checked: boolean; onChange: (on: boolean) => void }) =>
    <label className="flex items-center gap-2 text-sm pointer-coarse:min-h-11">
        <input type="checkbox" checked={checked} onChange={e => onChange(e.target.checked)}/>{label}
    </label>;

function NewKey({ name, secret, canRequest, onDone }: { name: string; secret: string; canRequest: boolean; onDone: () => void }) {
    const run = useRun();
    return <Panel title={`Key for ${name}`}>
        <p className="text-sm">Copy it now: it’s shown only once. Anyone with it can read what this app reads, so keep it in the app’s
            server settings, never in a web page or a phone app.</p>
        <code className="break-all rounded bg-surface-100 dark:bg-surface-900 p-2 text-sm">{secret}</code>
        <div><Btn onClick={() => run(() => navigator.clipboard.writeText(secret), "Copied")}>Copy key</Btn></div>
        <Note>For whoever builds the app:</Note>
        <pre className="text-xs whitespace-pre-wrap rounded bg-surface-100 dark:bg-surface-900 p-2">{`Authorization: Bearer <key>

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
        <div><Btn ghost onClick={onDone}>Done</Btn></div>
    </Panel>;
}
