/**
 * Sender devices for your texts: a Mac with Messages, an Android SMS gateway, or anything else
 * that sends from your number. Each gets a key, shown once; only its SHA-256 is saved (as the
 * document id), and the server (mcp/src/texts.ts) finds the device by hashing the key it's sent.
 */
import React, { useEffect, useState } from "react";
import { collection, deleteDoc, doc, getFirestore, onSnapshot, query, serverTimestamp, setDoc, Timestamp, where } from "firebase/firestore";
import { Btn, Empty, inputClass, Note, Panel, useRun } from "./ui";
import { useMe } from "./data";

const DEVICES = "textDevices";
/** The CMS's main address: Hosting sends /texts/* there to the server. Other addresses don't. */
export const TEXTS_API = "https://admin-stmarychicago.web.app/texts";

type Device = { id: string; name: string; createdAt?: Timestamp; lastSeenAt?: Timestamp };

const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, "0")).join("");
export const newKey = () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))))
    .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
export const sha256 = async (s: string) => hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
export const day = (t?: Timestamp) => t ? t.toDate().toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "never";

export function DevicesPanel({ onDone }: { onDone: () => void }) {
    const me = useMe();
    const run = useRun();
    const [devices, setDevices] = useState<Device[]>([]);
    const [name, setName] = useState("");
    const [shown, setShown] = useState<{ name: string; key: string } | null>(null);
    const [error, setError] = useState("");

    useEffect(() => {
        if (!me.email) return;
        return onSnapshot(query(collection(getFirestore(), DEVICES), where("owner", "==", me.email)),
            snap => { setError(""); setDevices(snap.docs.map(d => ({ ...d.data(), id: d.id }) as Device)); },
            e => setError(e.message));
    }, [me.email]);

    const add = () => run(async () => {
        if (!name.trim()) throw new Error("Name the device, e.g. Mac mini.");
        const key = newKey();
        await setDoc(doc(getFirestore(), DEVICES, await sha256(key)), { owner: me.email, name: name.trim(), createdAt: serverTimestamp() });
        setShown({ name: name.trim(), key });
        setName("");
    });

    const remove = (d: Device) => window.confirm(`Remove ${d.name}? It stops sending your texts at once.`)
        && run(() => deleteDoc(doc(getFirestore(), DEVICES, d.id)), "Removed");

    const copy = (s: string) => run(() => navigator.clipboard.writeText(s), "Copied");

    return <Panel title="Sender devices">
        <Note>A sender device checks your queue and sends your due texts from your own number, such as a Mac with
            Messages or an Android phone with an SMS gateway app. It sees only your texts.</Note>
        {error && <Empty>Couldn’t load your devices: {error}</Empty>}
        {devices.length > 0 && <ul className="flex flex-col divide-y divide-surface-200 dark:divide-surface-700">
            {devices.map(d => <li key={d.id} className="py-2 flex flex-wrap items-center justify-between gap-2">
                <span><b>{d.name}</b> <Note>added {day(d.createdAt)} · last checked in {day(d.lastSeenAt)}</Note></span>
                <Btn ghost onClick={() => remove(d)}>Remove</Btn>
            </li>)}
        </ul>}
        {shown ? <div className="rounded-lg border border-primary/40 p-3 flex flex-col gap-2">
            <p className="text-sm"><b>Key for {shown.name}.</b> Copy it now: it’s shown only once. Anyone with it can send your texts, so give it only to the device.</p>
            <code className="break-all rounded bg-surface-100 dark:bg-surface-900 p-2 text-sm">{shown.key}</code>
            <div><Btn onClick={() => copy(shown.key)}>Copy key</Btn></div>
            <Note>How the device uses it, every few minutes:</Note>
            <pre className="text-xs whitespace-pre-wrap rounded bg-surface-100 dark:bg-surface-900 p-2">{`Authorization: Bearer <key>
Content-Type: application/json

POST ${TEXTS_API}/claim
  → { "texts": [{ "id", "to", "phone", "body" }] }   (now claimed)
Send each text, then report it:
POST ${TEXTS_API}/<id>/sent
POST ${TEXTS_API}/<id>/failed   body: { "error": "why" }`}</pre>
            <Note>A claimed text with no report after 30 minutes shows as stuck here, and is never sent twice on its own.</Note>
            <div><Btn ghost onClick={() => setShown(null)}>Done</Btn></div>
        </div> : <form className="flex flex-wrap gap-2 items-center" onSubmit={e => { e.preventDefault(); add(); }}>
            <input className={inputClass} value={name} placeholder="Device name, e.g. Mac mini" aria-label="Device name"
                   maxLength={100} onChange={e => setName(e.target.value)}/>
            <Btn type="submit">Add device</Btn>
            <Btn ghost type="button" onClick={onDone}>Close</Btn>
        </form>}
    </Panel>;
}
