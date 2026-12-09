/**
 * Birthday texts in two steps: 1 Sort (how close you are to each person), 2 Messages (edit the
 * drafts and add them to your queue). Plus your own contacts and your templates. Your tiers,
 * templates and contacts are yours alone (textPrefs/{your email}). Logic: ../birthdayTexts.ts.
 */
import React, { useEffect, useMemo, useState } from "react";
import { deleteField, doc, getFirestore, onSnapshot, serverTimestamp, setDoc, writeBatch, type DocumentData } from "firebase/firestore";
import {
    birthdayDocId, type BirthdayItem, birthdayItems, birthdaySendAt, birthdayTextKey, type BTier, type Contact, contactKey,
    draftFor, normBirthday, PREFS_COLLECTION, type Prefs, prefsOf, type Templates, TIER_NAMES, tierOf
} from "../birthdayTexts";
import { fmtDate as formatDate, fmtPhone } from "../people";
import type { Household } from "../types";
import { type Text, textablePhone, TEXTS_COLLECTION } from "../texts";
import { uid } from "../helpers";
import { newDoc } from "./textData";
import { useMe } from "./data";
import { Btn, Empty, inputClass, Note, Panel, useRun } from "./ui";

type Step = "sort" | "messages" | "people" | "settings";
const STEPS: [Step, string][] = [["sort", "1 Sort"], ["messages", "2 Messages"], ["people", "My people"], ["settings", "Settings"]];
const TIERS: BTier[] = [1, 2, 3, 4];

function usePrefs(email: string, name: string) {
    const [state, setState] = useState<{ data?: Partial<Prefs>; loading: boolean; error?: string }>({ loading: true });
    useEffect(() => {
        if (!email) { setState({ loading: false }); return; }
        setState({ loading: true });
        return onSnapshot(doc(getFirestore(), PREFS_COLLECTION, email),
            s => setState({ data: s.data() as Partial<Prefs> | undefined, loading: false }),
            err => setState({ loading: false, error: err.message }));
    }, [email]);
    const prefs = useMemo(() => prefsOf(state.data, name), [state.data, name]);
    // Merge keeps the other settings; maps merge key by key, lists are replaced whole.
    // Always write `tiers` via nested map merge (never dot-concatenated paths) so dots in ids stay literal keys.
    const save = (fields: DocumentData) => setDoc(doc(getFirestore(), PREFS_COLLECTION, email), { ...fields, updatedAt: serverTimestamp() }, { merge: true });
    return { prefs, loading: state.loading, error: state.error, save };
}

/** The text for one birthday, ready for the queue. Past same-day times go out now instead of landing "late". */
function queued(owner: string, item: BirthdayItem, body: string, prefs: Prefs, now: Date = new Date()) {
    const r = item.recipient!;
    return newDoc(owner, {
        toName: r.kind === "parent" ? `${r.name} (for ${item.name})` : r.name, phone: r.phone, body,
        sendAt: birthdaySendAt(item.date, prefs.sendTime, now), hid: r.hid, personId: r.personId, about: birthdayTextKey(item.key, item.date)
    }, "birthday");
}

export function BirthdaysView({ texts, textsLoading, textsError, households, today }: {
    texts: Text[];
    textsLoading: boolean;
    textsError?: string;
    households: { docs: Household[]; loading: boolean; error?: string };
    today: string;
}) {
    const me = useMe();
    const run = useRun();
    const { prefs, loading, error, save } = usePrefs(me.email, me.name);
    const [step, setStep] = useState<Step>("sort");
    const [days, setDays] = useState(30);
    const items = useMemo(() => birthdayItems(households.docs, prefs.contacts, new Date(`${today}T12:00:00`), days), [households.docs, prefs.contacts, today, days]);
    const done = useMemo(() => new Set(texts.filter(t => t.about && t.status !== "cancelled").map(t => t.about!)), [texts]);

    if (loading || households.loading || textsLoading) return <Empty>Loading…</Empty>;
    if (error) return <Empty>Couldn’t load your birthday settings: {error}</Empty>;
    if (textsError) return <Empty>Couldn’t load your text queue: {textsError}</Empty>;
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
    const [busy, setBusy] = useState(false);
    const rows = items.filter(i => { const t = tierOf(i, prefs.tiers); return i.recipient && t && t !== 4; });
    const waiting = rows.filter(i => !done.has(birthdayTextKey(i.key, i.date)));
    const body = (i: BirthdayItem) => edits[i.key] ?? draftFor(i, tierOf(i, prefs.tiers)!, prefs);
    const ready = waiting.filter(i => body(i).trim());

    const checkLen = (i: BirthdayItem, text: string) => {
        if (text.length > 2000) throw new Error(`The message for ${i.name} is over 2,000 characters.`);
    };

    const addOne = (i: BirthdayItem) => {
        if (busy) return;
        setBusy(true);
        return run(async () => {
            const text = body(i).trim();
            if (!text) throw new Error("Write the message.");
            checkLen(i, text);
            const id = await birthdayDocId(me.email, birthdayTextKey(i.key, i.date));
            await setDoc(doc(getFirestore(), TEXTS_COLLECTION, id), queued(me.email, i, text, prefs));
        }, "Added to your queue").finally(() => setBusy(false));
    };

    const addAll = () => {
        if (busy || !ready.length) return;
        const list = ready.map(i => ({ i, text: body(i).trim() }));
        setBusy(true);
        return run(async () => {
            for (const { i, text } of list) checkLen(i, text);
            const db = getFirestore();
            const now = new Date();
            const ids = await Promise.all(list.map(({ i }) => birthdayDocId(me.email, birthdayTextKey(i.key, i.date))));
            for (let k = 0; k < list.length; k += 400) {
                const b = writeBatch(db);
                for (let j = k; j < Math.min(k + 400, list.length); j++) {
                    const { i, text } = list[j];
                    b.set(doc(db, TEXTS_COLLECTION, ids[j]), queued(me.email, i, text, prefs, now));
                }
                await b.commit();
            }
        }, `Added ${list.length} ${list.length === 1 ? "text" : "texts"} to your queue`).finally(() => setBusy(false));
    };

    if (!rows.length) return <Empty>Nothing to write yet: sort the birthdays first (1 to 3 get a text).</Empty>;
    return <Panel title={waiting.length ? `${waiting.length} drafts` : "All added to your queue"}>
        <div className="flex flex-wrap items-center justify-between gap-2">
            <Note>Each goes out at {prefs.sendTime} on the birthday. Edit any draft before adding it.</Note>
            {waiting.length > 1 && <Btn disabled={busy || !ready.length} onClick={addAll}>Add all {ready.length}</Btn>}
        </div>
        <ul className="flex flex-col divide-y divide-surface-200 dark:divide-surface-700">
            {rows.map(i => {
                const isDone = done.has(birthdayTextKey(i.key, i.date));
                return <li key={i.key} className="py-3 flex flex-col gap-2">
                    <span><b>{i.name}</b> · {formatDate(i.date)} · <Note>{TIER_NAMES[tierOf(i, prefs.tiers)!]} · {who(i)}</Note></span>
                    {isDone ? <Note>In your queue.</Note> : <>
                        <textarea className={inputClass + " min-h-20"} value={body(i)} maxLength={2000} aria-label={`Birthday text for ${i.name}`}
                                  onChange={e => setEdits({ ...edits, [i.key]: e.target.value })}/>
                        <div><Btn disabled={busy || !body(i).trim()} onClick={() => addOne(i)}>Add to queue</Btn></div>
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
    const remove = (c: Contact) => window.confirm(`Remove ${c.name}?`)
        && run(() => save({
            contacts: prefs.contacts.filter(x => x.id !== c.id),
            tiers: { [contactKey(c.id)]: deleteField() }
        }), "Removed");

    return <Panel title="My people">
        <Note>People who aren’t in the parish directory but should get a birthday text from you. Only you see this list.</Note>
        {prefs.contacts.length > 0 && <ul className="flex flex-col divide-y divide-surface-200 dark:divide-surface-700">
            {[...prefs.contacts].sort((a, b) => a.name.localeCompare(b.name)).map(c => <li key={c.id} className="py-2 flex flex-wrap items-center justify-between gap-2">
                <span><b>{c.name}</b> <Note>{fmtPhone(c.phone)} · {c.birthday}{c.label ? " · " + c.label : ""}</Note></span>
                <Btn ghost onClick={() => remove(c)}>Remove</Btn>
            </li>)}
        </ul>}
        <form className="flex flex-wrap gap-2 items-center" onSubmit={e => { e.preventDefault(); add(); }}>
            <input className={inputClass} maxLength={200} placeholder="Name" aria-label="Name" value={f.name} onChange={e => setF({ ...f, name: e.target.value })}/>
            <input className={inputClass} maxLength={30} type="tel" placeholder="(630) 555-0100" aria-label="Phone" value={f.phone} onChange={e => setF({ ...f, phone: e.target.value })}/>
            <input className={inputClass + " w-36"} maxLength={20} placeholder="3/14 or 3/14/1985" aria-label="Birthday" value={f.birthday} onChange={e => setF({ ...f, birthday: e.target.value })}/>
            <input className={inputClass} maxLength={100} placeholder="Label, e.g. family" aria-label="Label" value={f.label} onChange={e => setF({ ...f, label: e.target.value })}/>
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
    const [dirty, setDirty] = useState(false);
    useEffect(() => {
        if (!dirty) setF({ templates: prefs.templates, signature: prefs.signature, sendTime: prefs.sendTime });
    }, [dirty, prefs.templates, prefs.signature, prefs.sendTime]);
    const edit = (next: typeof f) => { setDirty(true); setF(next); };
    const submit = () => run(async () => {
        await save(f);
        setDirty(false);
    }, "Saved");

    return <Panel title="Birthday text settings">
        <Note>{"{first}"} becomes the person’s first name (or nickname), {"{signature}"} your signature. Changes apply to new drafts.</Note>
        <form className="grid gap-3" onSubmit={e => { e.preventDefault(); submit(); }}>
            {TEMPLATE_LABELS.map(([k, label]) => <label key={k} className="flex flex-col gap-1 text-sm">{label}
                <textarea className={inputClass + " min-h-20"} maxLength={2000} value={f.templates[k]}
                          onChange={e => edit({ ...f, templates: { ...f.templates, [k]: e.target.value } })}/>
            </label>)}
            <div className="flex flex-wrap gap-3">
                <label className="flex flex-col gap-1 text-sm">Signature
                    <input className={inputClass} maxLength={200} value={f.signature} onChange={e => edit({ ...f, signature: e.target.value })}/>
                </label>
                <label className="flex flex-col gap-1 text-sm">Send time on the day
                    <input className={inputClass} type="time" value={f.sendTime} onChange={e => edit({ ...f, sendTime: e.target.value || "08:00" })}/>
                </label>
            </div>
            <div><Btn type="submit">Save</Btn></div>
        </form>
    </Panel>;
}
