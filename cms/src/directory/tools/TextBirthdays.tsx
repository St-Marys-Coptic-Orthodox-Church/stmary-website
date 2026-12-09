/**
 * Birthday texts in two steps: 1 Sort (how close you are to each person), 2 Messages (edit the
 * drafts and add them to your queue). Plus your own contacts and your templates. Your tiers,
 * templates and contacts are yours alone (textPrefs/{your email}). Logic: ../birthdayTexts.ts.
 */
import React, { useEffect, useMemo, useState } from "react";
import { addDoc, collection, doc, getFirestore, onSnapshot, serverTimestamp, setDoc, writeBatch, type DocumentData } from "firebase/firestore";
import {
    type BirthdayItem, birthdayItems, birthdayTextKey, type BTier, type Contact, draftFor, normBirthday, PREFS_COLLECTION,
    type Prefs, prefsOf, type Templates, TIER_NAMES, tierOf
} from "../birthdayTexts";
import { fmtDate as formatDate, fmtPhone } from "../people";
import { COLLECTIONS, type Household } from "../types";
import { localDate, type Text, textablePhone, TEXTS_COLLECTION } from "../texts";
import { uid } from "../helpers";
import { newDoc } from "./textData";
import { useLive, useMe } from "./data";
import { Btn, Empty, inputClass, Note, Panel, useRun } from "./ui";

type Step = "sort" | "messages" | "people" | "settings";
const STEPS: [Step, string][] = [["sort", "1 Sort"], ["messages", "2 Messages"], ["people", "My people"], ["settings", "Settings"]];
const TIERS: BTier[] = [1, 2, 3, 4];

function usePrefs(email: string, name: string) {
    const [data, setData] = useState<Partial<Prefs> | undefined>();
    const [loading, setLoading] = useState(true);
    useEffect(() => {
        if (!email) return;
        return onSnapshot(doc(getFirestore(), PREFS_COLLECTION, email), s => { setData(s.data() as Partial<Prefs> | undefined); setLoading(false); });
    }, [email]);
    const prefs = useMemo(() => prefsOf(data, name), [data, name]);
    // Merge keeps the other settings; maps merge key by key, lists are replaced whole.
    const save = (fields: DocumentData) => setDoc(doc(getFirestore(), PREFS_COLLECTION, email), { ...fields, updatedAt: serverTimestamp() }, { merge: true });
    return { prefs, loading, save };
}

/** The text for one birthday, ready for the queue. */
function queued(owner: string, item: BirthdayItem, body: string, prefs: Prefs) {
    const r = item.recipient!;
    return newDoc(owner, {
        toName: r.kind === "parent" ? `${r.name} (for ${item.name})` : r.name, phone: r.phone, body,
        sendAt: localDate(item.date, prefs.sendTime), hid: r.hid, personId: r.personId, about: birthdayTextKey(item.key, item.date)
    }, "birthday");
}

export function BirthdaysView({ texts }: { texts: Text[] }) {
    const me = useMe();
    const run = useRun();
    const { prefs, loading, save } = usePrefs(me.email, me.name);
    const households = useLive<Household>(COLLECTIONS.households);
    const [step, setStep] = useState<Step>("sort");
    const [days, setDays] = useState(30);
    const items = useMemo(() => birthdayItems(households.docs, prefs.contacts, new Date(), days), [households.docs, prefs.contacts, days]);
    const done = useMemo(() => new Set(texts.filter(t => t.about && t.status !== "cancelled").map(t => t.about!)), [texts]);

    if (loading || households.loading) return <Empty>Loading…</Empty>;
    if (households.error) return <Empty>Couldn’t load the directory: {households.error}</Empty>;

    return <>
        <div className="flex flex-wrap items-center gap-2">
            {STEPS.map(([id, label]) => <Btn key={id} ghost={step !== id} onClick={() => setStep(id)}>{label}</Btn>)}
            {(step === "sort" || step === "messages") && <label className="text-sm flex items-center gap-2 ml-auto">Next
                <select className={inputClass} value={days} onChange={e => setDays(Number(e.target.value))}>
                    {[7, 14, 30, 60].map(n => <option key={n} value={n}>{n} days</option>)}
                </select></label>}
        </div>
        {step === "sort" && <SortStep items={items} prefs={prefs}
                                      setTier={(key, t) => run(() => save({ tiers: { [key]: t } }))}/>}
        {step === "messages" && <MessagesStep items={items} prefs={prefs} done={done}/>}
        {step === "people" && <PeopleStep prefs={prefs} save={save}/>}
        {step === "settings" && <SettingsStep prefs={prefs} save={save}/>}
    </>;
}

const who = (item: BirthdayItem) => item.recipient?.kind === "parent" ? `text goes to ${item.recipient.name}`
    : item.recipient ? fmtPhone(item.recipient.phone) : "no phone";

function SortStep({ items, prefs, setTier }: { items: BirthdayItem[]; prefs: Prefs; setTier: (key: string, t: BTier) => void }) {
    if (!items.length) return <Empty>No birthdays in this range.</Empty>;
    const open = items.filter(i => i.recipient && !tierOf(i, prefs.tiers)).length;
    return <Panel title={open ? `${open} to sort` : "All sorted"}>
        <Note>How close are you? 1 Close, 2 Casual, 3 Distant (signed with your name), 4 Skip. It’s remembered for next year.</Note>
        <ul className="flex flex-col divide-y divide-surface-200 dark:divide-surface-700">
            {items.map(i => {
                const own = prefs.tiers[i.key];
                const t = tierOf(i, prefs.tiers);
                return <li key={i.key} className="py-2 flex flex-wrap items-center justify-between gap-2">
                    <span className="flex flex-col">
                        <span><b>{i.name}</b>{i.turning !== null ? ` turns ${i.turning}` : ""} · {formatDate(i.date)}</span>
                        <Note>{who(i)}{i.label ? " · " + i.label : ""}{t && !own ? " · tier from parent" : ""}</Note>
                    </span>
                    {i.recipient && <span className="flex gap-1" role="group" aria-label={`Tier for ${i.name}`}>
                        {TIERS.map(n => <Btn key={n} ghost={t !== n} title={TIER_NAMES[n]} aria-pressed={t === n}
                                             onClick={() => setTier(i.key, n)}>{n} {TIER_NAMES[n].split(",")[0]}</Btn>)}
                    </span>}
                </li>;
            })}
        </ul>
    </Panel>;
}

function MessagesStep({ items, prefs, done }: { items: BirthdayItem[]; prefs: Prefs; done: Set<string> }) {
    const me = useMe();
    const run = useRun();
    const [edits, setEdits] = useState<Record<string, string>>({});
    const rows = items.filter(i => { const t = tierOf(i, prefs.tiers); return i.recipient && t && t !== 4; });
    const waiting = rows.filter(i => !done.has(birthdayTextKey(i.key, i.date)));
    const body = (i: BirthdayItem) => edits[i.key] ?? draftFor(i, tierOf(i, prefs.tiers)!, prefs);

    const addOne = (i: BirthdayItem) => run(() => addDoc(collection(getFirestore(), TEXTS_COLLECTION), queued(me.email, i, body(i).trim(), prefs)), "Added to your queue");
    const addAll = () => run(async () => {
        const b = writeBatch(getFirestore());
        for (const i of waiting.filter(i => body(i).trim())) b.set(doc(collection(getFirestore(), TEXTS_COLLECTION)), queued(me.email, i, body(i).trim(), prefs));
        await b.commit();
    }, `Added ${waiting.length} texts to your queue`);

    if (!rows.length) return <Empty>Nothing to write yet: sort the birthdays first (1 to 3 get a text).</Empty>;
    return <Panel title={waiting.length ? `${waiting.length} drafts` : "All added to your queue"}>
        <div className="flex flex-wrap items-center justify-between gap-2">
            <Note>Each goes out at {prefs.sendTime} on the birthday. Edit any draft before adding it.</Note>
            {waiting.length > 1 && <Btn onClick={addAll}>Add all {waiting.length}</Btn>}
        </div>
        <ul className="flex flex-col divide-y divide-surface-200 dark:divide-surface-700">
            {rows.map(i => {
                const isDone = done.has(birthdayTextKey(i.key, i.date));
                return <li key={i.key} className="py-3 flex flex-col gap-2">
                    <span><b>{i.name}</b> · {formatDate(i.date)} · <Note>{TIER_NAMES[tierOf(i, prefs.tiers)!]} · {who(i)}</Note></span>
                    {isDone ? <Note>In your queue.</Note> : <>
                        <textarea className={inputClass + " min-h-20"} value={body(i)} maxLength={2000} aria-label={`Birthday text for ${i.name}`}
                                  onChange={e => setEdits({ ...edits, [i.key]: e.target.value })}/>
                        <div><Btn disabled={!body(i).trim()} onClick={() => addOne(i)}>Add to queue</Btn></div>
                    </>}
                </li>;
            })}
        </ul>
    </Panel>;
}

function PeopleStep({ prefs, save }: { prefs: Prefs; save: (f: DocumentData) => Promise<void> }) {
    const run = useRun();
    const blank = { name: "", phone: "", birthday: "", label: "" };
    const [f, setF] = useState(blank);
    const add = () => run(async () => {
        const birthday = normBirthday(f.birthday);
        if (!f.name.trim()) throw new Error("Enter a name.");
        if (!textablePhone(f.phone)) throw new Error("Enter a 10-digit phone number.");
        if (!birthday) throw new Error("Enter the birthday as 3/14 or 3/14/1985.");
        const c: Contact = { id: uid(), name: f.name.trim(), phone: f.phone.trim(), birthday, label: f.label.trim() };
        await save({ contacts: [...prefs.contacts, c] });
        setF(blank);
    }, "Added");
    const remove = (c: Contact) => window.confirm(`Remove ${c.name}?`) && run(() => save({ contacts: prefs.contacts.filter(x => x.id !== c.id) }), "Removed");

    return <Panel title="My people">
        <Note>People who aren’t in the parish directory but should get a birthday text from you. Only you see this list.</Note>
        {prefs.contacts.length > 0 && <ul className="flex flex-col divide-y divide-surface-200 dark:divide-surface-700">
            {[...prefs.contacts].sort((a, b) => a.name.localeCompare(b.name)).map(c => <li key={c.id} className="py-2 flex flex-wrap items-center justify-between gap-2">
                <span><b>{c.name}</b> <Note>{fmtPhone(c.phone)} · {c.birthday}{c.label ? " · " + c.label : ""}</Note></span>
                <Btn ghost onClick={() => remove(c)}>Remove</Btn>
            </li>)}
        </ul>}
        <form className="flex flex-wrap gap-2 items-center" onSubmit={e => { e.preventDefault(); add(); }}>
            <input className={inputClass} placeholder="Name" aria-label="Name" value={f.name} onChange={e => setF({ ...f, name: e.target.value })}/>
            <input className={inputClass} type="tel" placeholder="(630) 555-0100" aria-label="Phone" value={f.phone} onChange={e => setF({ ...f, phone: e.target.value })}/>
            <input className={inputClass + " w-36"} placeholder="3/14 or 3/14/1985" aria-label="Birthday" value={f.birthday} onChange={e => setF({ ...f, birthday: e.target.value })}/>
            <input className={inputClass} placeholder="Label, e.g. family" aria-label="Label" value={f.label} onChange={e => setF({ ...f, label: e.target.value })}/>
            <Btn type="submit">Add</Btn>
        </form>
    </Panel>;
}

const TEMPLATE_LABELS: [keyof Templates, string][] = [
    ["close", "1 Close"], ["casual", "2 Casual"], ["distant", "3 Distant, signed"], ["child", "Child (sent to a parent)"]
];

function SettingsStep({ prefs, save }: { prefs: Prefs; save: (f: DocumentData) => Promise<void> }) {
    const run = useRun();
    const [f, setF] = useState({ templates: prefs.templates, signature: prefs.signature, sendTime: prefs.sendTime });
    return <Panel title="Birthday text settings">
        <Note>{"{first}"} becomes the person’s first name (or nickname), {"{signature}"} your signature. Changes apply to new drafts.</Note>
        <form className="grid gap-3" onSubmit={e => { e.preventDefault(); run(() => save(f), "Saved"); }}>
            {TEMPLATE_LABELS.map(([k, label]) => <label key={k} className="flex flex-col gap-1 text-sm">{label}
                <textarea className={inputClass + " min-h-20"} maxLength={2000} value={f.templates[k]}
                          onChange={e => setF({ ...f, templates: { ...f.templates, [k]: e.target.value } })}/>
            </label>)}
            <div className="flex flex-wrap gap-3">
                <label className="flex flex-col gap-1 text-sm">Signature
                    <input className={inputClass} maxLength={200} value={f.signature} onChange={e => setF({ ...f, signature: e.target.value })}/>
                </label>
                <label className="flex flex-col gap-1 text-sm">Send time on the day
                    <input className={inputClass} type="time" value={f.sendTime} onChange={e => setF({ ...f, sendTime: e.target.value || "08:00" })}/>
                </label>
            </div>
            <div><Btn type="submit">Save</Btn></div>
        </form>
    </Panel>;
}
