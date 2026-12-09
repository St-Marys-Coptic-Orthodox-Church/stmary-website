/** The text queue: your own scheduled texts, sent from your own number. Logic is in ../texts.ts. */
import React, { useEffect, useMemo, useState } from "react";
import {
    addDoc, collection, deleteDoc, doc, getFirestore, onSnapshot, query, serverTimestamp, Timestamp, updateDoc,
    where, writeBatch, type DocumentData
} from "firebase/firestore";
import { canTextHere } from "../device";
import { fmtPhone, fullName, isoDay, live } from "../people";
import { COLLECTIONS, type Household } from "../types";
import {
    LATE_HOURS, localDate, type NewText, parseTextCsv, smsHref, STUCK_MINUTES, TEXT_CSV_HEAD, TEXT_TABS,
    type Text, textablePhone, textKey, TEXTS_COLLECTION, type TextSource, type TextState, textState, type TextTab
} from "../texts";
import { toCSV } from "../csv";
import { useLive, useMe } from "./data";
import { DevicesPanel } from "./TextDevices";
import { Btn, download, Empty, inputClass, Note, Page, Panel, useRun } from "./ui";

const db = () => getFirestore();
const ref = (id: string) => doc(db(), TEXTS_COLLECTION, id);
const toDate = (v: unknown) => (v instanceof Timestamp ? v.toDate() : null);

/** Your texts, live. The rules only allow a list filtered to your own email. */
function useMyTexts(email: string) {
    const [state, setState] = useState<{ texts: Text[]; loading: boolean; error?: string }>({ texts: [], loading: true });
    useEffect(() => {
        if (!email) return;
        return onSnapshot(query(collection(db(), TEXTS_COLLECTION), where("owner", "==", email)),
            snap => setState({
                loading: false,
                texts: snap.docs.map(d => {
                    const x = d.data();
                    return { ...x, id: d.id, sendAt: toDate(x.sendAt) ?? new Date(0), claimedAt: toDate(x.claimedAt), sentAt: toDate(x.sentAt) } as Text;
                })
            }),
            err => setState({ texts: [], loading: false, error: err.message }));
    }, [email]);
    return state;
}

const newDoc = (owner: string, t: NewText & { hid?: string; personId?: string; note?: string }, source: TextSource): DocumentData => ({
    owner, phone: t.phone.trim(), body: t.body.trim(), sendAt: Timestamp.fromDate(t.sendAt), status: "scheduled", source,
    toName: (t.toName || "").trim(), hid: t.hid || "", personId: t.personId || "", note: (t.note || "").trim(),
    attempts: 0, createdAt: serverTimestamp(), updatedAt: serverTimestamp()
});

const patch = (id: string, fields: DocumentData) => updateDoc(ref(id), { ...fields, updatedAt: serverTimestamp() });
const MARK_SENT = { status: "sent", sentAt: serverTimestamp(), error: "" };
const CANCEL = { status: "cancelled" };

/** Applies the same change to many texts, in batches under Firestore's 500-write limit. */
async function patchMany(ids: string[], fields: DocumentData) {
    for (let i = 0; i < ids.length; i += 400) {
        const b = writeBatch(db());
        for (const id of ids.slice(i, i + 400)) b.update(ref(id), { ...fields, updatedAt: serverTimestamp() });
        await b.commit();
    }
}

const STATE_LABEL: Record<TextState, [string, string]> = {
    upcoming: ["Scheduled", "bg-surface-200 dark:bg-surface-700"],
    due: ["Due now", "bg-blue-100 text-blue-900 dark:bg-blue-900 dark:text-blue-100"],
    sending: ["Sending", "bg-blue-100 text-blue-900 dark:bg-blue-900 dark:text-blue-100"],
    late: ["Late: approve to send", "bg-orange-100 text-orange-900 dark:bg-orange-900 dark:text-orange-100"],
    stuck: ["Stuck: did it send?", "bg-red-100 text-red-900 dark:bg-red-900 dark:text-red-100"],
    failed: ["Failed", "bg-red-100 text-red-900 dark:bg-red-900 dark:text-red-100"],
    sent: ["Sent", "bg-green-100 text-green-900 dark:bg-green-900 dark:text-green-100"],
    cancelled: ["Cancelled", "bg-surface-200 dark:bg-surface-700"]
};

const when = (d: Date) => d.toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const inputValue = (d: Date) => isoDay(d) + "T" + String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");

export function TextsView() {
    const me = useMe();
    const run = useRun();
    const { texts, loading, error } = useMyTexts(me.email);
    const households = useLive<Household>(COLLECTIONS.households);
    const [tab, setTab] = useState<TextTab>("upcoming");
    const [editing, setEditing] = useState<Text | "new" | null>(null);
    const [importing, setImporting] = useState(false);
    const [devices, setDevices] = useState(false);
    const [picked, setPicked] = useState<Set<string>>(new Set());
    // Re-check states every minute, so "upcoming" turns "due" without a reload.
    const [now, setNow] = useState(() => new Date());
    useEffect(() => { const t = setInterval(() => setNow(new Date()), 60_000); return () => clearInterval(t); }, []);

    const withState = useMemo(() => texts.map(t => ({ t, s: textState(t, now) })), [texts, now]);
    const counts = Object.fromEntries(TEXT_TABS.map(([id, , states]) =>
        [id, withState.filter(x => (states as readonly TextState[]).includes(x.s)).length])) as Record<TextTab, number>;
    const shown = useMemo(() => {
        const states = TEXT_TABS.find(x => x[0] === tab)![2] as readonly TextState[];
        const list = withState.filter(x => states.includes(x.s));
        const dir = tab === "upcoming" || tab === "attention" ? 1 : -1;
        return list.sort((a, b) => dir * (a.t.sendAt.getTime() - b.t.sendAt.getTime()));
    }, [withState, tab]);
    useEffect(() => setPicked(new Set()), [tab]);

    const bulk = (fields: DocumentData, ok: string) => run(() => patchMany([...picked], fields), ok).then(done => done && setPicked(new Set()));

    return <Page title="Texts"
                 sub={`Your own scheduled texts. They go out from your number: tap Text on your phone, or let a sender device send them. Texts more than ${LATE_HOURS} hours late wait for your approval.`}
                 actions={<>
                     <Btn onClick={() => { setImporting(false); setEditing("new"); }}>New text</Btn>
                     <Btn ghost onClick={() => { setEditing(null); setImporting(true); }}>Import CSV</Btn>
                     <Btn ghost onClick={() => { setEditing(null); setImporting(false); setDevices(true); }}>Sender devices</Btn>
                 </>}>
        {error && <Empty>Couldn’t load your texts: {error}</Empty>}
        {/* Only the panel's own Close or Done closes it, so a key on screen can't be lost to another button. */}
        {devices && <DevicesPanel onDone={() => setDevices(false)}/>}
        {editing && <TextForm text={editing === "new" ? null : editing} households={households.docs}
                              onDone={() => setEditing(null)}/>}
        {importing && <ImportPanel existing={new Set(texts.filter(t => t.status !== "cancelled").map(textKey))}
                                   onDone={() => setImporting(false)}/>}
        {counts.attention > 0 && tab !== "attention" &&
            <div className="rounded-lg border-l-4 border-red-500 bg-red-50 dark:bg-red-950 px-4 py-3 flex flex-wrap items-center justify-between gap-2">
                <span>{counts.attention} text{counts.attention === 1 ? " needs" : "s need"} you: late, stuck or failed.</span>
                <Btn onClick={() => setTab("attention")}>Review</Btn>
            </div>}

        <div className="flex flex-wrap gap-2" role="tablist">
            {TEXT_TABS.map(([id, label]) =>
                <Btn key={id} ghost={tab !== id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)}>
                    {label} <span className="opacity-70 ml-1">{counts[id]}</span>
                </Btn>)}
        </div>

        {picked.size > 0 && <Panel>
            <div className="flex flex-wrap items-center gap-2">
                <span>{picked.size} selected</span>
                <Btn onClick={() => bulk(MARK_SENT, "Marked as sent")}>Mark sent</Btn>
                {tab !== "cancelled" && <Btn ghost onClick={() => bulk(CANCEL, "Cancelled")}>Cancel texts</Btn>}
                <Btn ghost onClick={() => setPicked(new Set())}>Clear</Btn>
            </div>
        </Panel>}

        {loading ? <Empty>Loading…</Empty> : !shown.length ? <Empty>No texts here.</Empty> :
            <Panel>
                <label className="flex items-center gap-2 text-sm">
                    <input type="checkbox" checked={picked.size === shown.length}
                           onChange={e => setPicked(e.target.checked ? new Set(shown.map(x => x.t.id)) : new Set())}/>
                    Select all {shown.length}
                </label>
                <ul className="flex flex-col divide-y divide-surface-200 dark:divide-surface-700">
                    {shown.map(({ t, s }) => <TextRow key={t.id} t={t} s={s} picked={picked.has(t.id)}
                                                      onPick={on => setPicked(p => { const n = new Set(p); if (on) n.add(t.id); else n.delete(t.id); return n; })}
                                                      onEdit={() => { setImporting(false); setEditing(t); }}/>)}
                </ul>
            </Panel>}
    </Page>;
}

function TextRow({ t, s, picked, onPick, onEdit }: { t: Text; s: TextState; picked: boolean; onPick: (on: boolean) => void; onEdit: () => void }) {
    const run = useRun();
    const [label, chip] = STATE_LABEL[s];
    const open = s !== "sent" && s !== "cancelled";
    const copy = () => run(() => navigator.clipboard.writeText(t.body), "Message copied. Send it, then mark it sent.");
    return <li className="py-3 flex flex-wrap items-start gap-3">
        <input type="checkbox" className="mt-1" checked={picked} onChange={e => onPick(e.target.checked)}
               aria-label={"Select the text to " + (t.toName || t.phone)}/>
        <div className="flex-1 min-w-56 flex flex-col gap-1">
            <div className="flex flex-wrap items-baseline gap-2">
                <b>{t.toName || fmtPhone(t.phone)}</b>
                {t.toName && <Note>{fmtPhone(t.phone)}</Note>}
                <span className={"text-xs rounded-full px-2 py-0.5 " + chip}>{label}</span>
            </div>
            <Note>{when(t.sendAt)}{t.source && t.source !== "manual" ? " · " + t.source : ""}
                {s === "sent" && t.sentAt ? " · sent " + when(t.sentAt) : ""}
                {s === "stuck" ? ` · a device took it over ${STUCK_MINUTES} minutes ago and never reported back` : ""}</Note>
            <p className="whitespace-pre-wrap text-sm line-clamp-4">{t.body}</p>
            {t.error && <Note className="text-red-600 dark:text-red-400">Error: {t.error}</Note>}
            {t.note && <Note>Note: {t.note}</Note>}
        </div>
        <div className="flex flex-wrap items-center gap-2 max-sm:w-full">
            {open && canTextHere() && textablePhone(t.phone) &&
                <a className="text-sm text-primary underline px-2 pointer-coarse:py-3" href={smsHref(t.phone, t.body)}>Text</a>}
            {open && <Btn ghost onClick={copy}>Copy</Btn>}
            {s === "late" && <Btn onClick={() => run(() => patch(t.id, { lateOk: true }), "Approved: it will go out now")}>Approve late</Btn>}
            {(s === "stuck" || s === "failed") && <Btn onClick={() => run(() => patch(t.id, { status: "scheduled", claimedAt: null, error: "", lateOk: true }), "Back in the queue")}>Resend</Btn>}
            {open && <Btn ghost={s !== "stuck"} onClick={() => run(() => patch(t.id, MARK_SENT), "Marked as sent")}>Mark sent</Btn>}
            {(s === "upcoming" || s === "due" || s === "late" || s === "failed") && <Btn ghost onClick={onEdit}>Edit</Btn>}
            {open && s !== "sending" && <Btn ghost onClick={() => run(() => patch(t.id, CANCEL), "Cancelled")}>Cancel</Btn>}
            {s === "cancelled" && <Btn ghost onClick={() => run(() => patch(t.id, { status: "scheduled" }), "Back in the queue")}>Restore</Btn>}
            {!open && <Btn ghost onClick={() => window.confirm("Delete this text for good?") && run(() => deleteDoc(ref(t.id)), "Deleted")}>Delete</Btn>}
        </div>
    </li>;
}

type PersonPick = { label: string; toName: string; phone: string; hid: string; personId: string };

/** Add or edit one text. Choosing someone from the directory fills in their name and phone. */
function TextForm({ text, households, onDone }: { text: Text | null; households: Household[]; onDone: () => void }) {
    const me = useMe();
    const run = useRun();
    const tomorrow = new Date(Date.now() + 86_400_000);
    const [f, setF] = useState({
        who: text?.toName || "", phone: text?.phone || "", body: text?.body || "", note: text?.note || "",
        at: inputValue(text?.sendAt ?? localDate(isoDay(tomorrow), "09:00")), hid: text?.hid || "", personId: text?.personId || ""
    });
    const people = useMemo<PersonPick[]>(() => households.filter(h => !h.archived).flatMap(h => (h.people || [])
        .filter(p => live(p) && textablePhone(p.phone || ""))
        .map(p => ({ label: `${fullName(p).trim()} · ${fmtPhone(p.phone)}`, toName: fullName(p).trim(), phone: p.phone!, hid: h.id, personId: p.id })))
        .sort((a, b) => a.label.localeCompare(b.label)), [households]);

    const choose = (v: string) => {
        const p = people.find(x => x.label === v);
        setF(p ? { ...f, who: p.toName, phone: fmtPhone(p.phone), hid: p.hid, personId: p.personId } : { ...f, who: v, hid: "", personId: "" });
    };

    const save = () => run(async () => {
        const sendAt = new Date(f.at);
        if (!textablePhone(f.phone)) throw new Error("Enter a 10-digit phone number.");
        if (!f.body.trim()) throw new Error("Write the message.");
        if (f.body.length > 2000) throw new Error("The message is over 2,000 characters.");
        if (isNaN(sendAt.getTime())) throw new Error("Choose when to send it.");
        const t = { toName: f.who, phone: f.phone, body: f.body, sendAt, hid: f.hid, personId: f.personId, note: f.note };
        if (!text) await addDoc(collection(db(), TEXTS_COLLECTION), newDoc(me.email, t, "manual"));
        else {
            const d = newDoc(me.email, t, text.source || "manual");
            // An edit puts a failed or late text back in the queue with its new time.
            await patch(text.id, { toName: d.toName, phone: d.phone, body: d.body, sendAt: d.sendAt, hid: d.hid, personId: d.personId, note: d.note, status: "scheduled", error: "", lateOk: false });
        }
        onDone();
    }, text ? "Saved" : "Added to the queue");

    return <Panel title={text ? "Edit text" : "New text"}>
        <form className="grid gap-3 sm:grid-cols-2" onSubmit={e => { e.preventDefault(); save(); }}>
            <label className="flex flex-col gap-1 text-sm">To
                <input className={inputClass} list="text-people" value={f.who} placeholder="Start typing a name"
                       onChange={e => choose(e.target.value)}/>
                <datalist id="text-people">{people.map(p => <option key={p.hid + p.personId} value={p.label}/>)}</datalist>
            </label>
            <label className="flex flex-col gap-1 text-sm">Phone
                <input className={inputClass} type="tel" value={f.phone} placeholder="(630) 555-0100"
                       onChange={e => setF({ ...f, phone: e.target.value })}/>
            </label>
            <label className="flex flex-col gap-1 text-sm">Send at
                <input className={inputClass} type="datetime-local" value={f.at} onChange={e => setF({ ...f, at: e.target.value })}/>
            </label>
            <label className="flex flex-col gap-1 text-sm">Note to yourself (not sent)
                <input className={inputClass} value={f.note} onChange={e => setF({ ...f, note: e.target.value })}/>
            </label>
            <label className="flex flex-col gap-1 text-sm sm:col-span-2">Message
                <textarea className={inputClass + " min-h-32"} value={f.body} maxLength={2000}
                          onChange={e => setF({ ...f, body: e.target.value })}/>
            </label>
            <div className="flex gap-2 sm:col-span-2">
                <Btn type="submit">{text ? "Save" : "Add to queue"}</Btn>
                <Btn ghost type="button" onClick={onDone}>Close</Btn>
            </div>
        </form>
    </Panel>;
}

/** Import texts from a CSV: shows what it found, then adds them. */
function ImportPanel({ existing, onDone }: { existing: Set<string>; onDone: () => void }) {
    const me = useMe();
    const run = useRun();
    const [found, setFound] = useState<ReturnType<typeof parseTextCsv> | null>(null);

    const read = async (file: File | undefined) => file && setFound(parseTextCsv(await file.text(), existing));
    const add = () => run(async () => {
        const texts = found!.texts;
        for (let i = 0; i < texts.length; i += 400) {
            const b = writeBatch(db());
            for (const t of texts.slice(i, i + 400)) b.set(doc(collection(db(), TEXTS_COLLECTION)), newDoc(me.email, t, "import"));
            await b.commit();
        }
        onDone();
    }, `Added ${found?.texts.length} texts`);

    return <Panel title="Import texts from a CSV">
        <Note>Columns: Name, Phone, Date, Time and Message. Time is optional (8:00 AM if empty). Texts already in your queue are skipped.</Note>
        <div className="flex flex-wrap gap-2 items-center">
            <input type="file" accept=".csv,text/csv" onChange={e => read(e.target.files?.[0])}/>
            <Btn ghost onClick={() => download("texts-template.csv", toCSV([TEXT_CSV_HEAD, ["Test Person", "(630) 555-0100", "2026-12-25", "8:00 AM", "Merry Christmas!"]]), "text/csv")}>
                Download a template</Btn>
        </div>
        {found && <>
            <p className="text-sm">{found.texts.length} text{found.texts.length === 1 ? "" : "s"} to add
                {found.skipped ? `, ${found.skipped} already in the queue` : ""}
                {found.errors.length ? `, ${found.errors.length} row${found.errors.length === 1 ? "" : "s"} with problems` : ""}.</p>
            {found.errors.length > 0 && <ul className="text-sm text-red-700 dark:text-red-300 list-disc pl-5 max-h-40 overflow-auto">
                {found.errors.map(e => <li key={e}>{e}</li>)}
            </ul>}
        </>}
        <div className="flex gap-2">
            <Btn disabled={!found?.texts.length} onClick={add}>Add {found?.texts.length || ""} to queue</Btn>
            <Btn ghost onClick={onDone}>Close</Btn>
        </div>
    </Panel>;
}
