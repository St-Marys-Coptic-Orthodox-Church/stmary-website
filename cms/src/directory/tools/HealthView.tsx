/** Data Health: missing, duplicate and questionable information, with claims, dismissals and inline fixes. */
import React, { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useNavigationController, useSnackbarController } from "@firecms/core";
import type { HealthMark, Household, Intake, Person } from "../types";
import { COLLECTIONS } from "../types";
import {
    checkFix, claimKey, dismissLabel, type FixField, type GroupId, healthScan, type HealthItem, type HealthScan, hContact,
    hMsg, type ListId, mergeDuplicate, setFamilyParish, setHead, setPersonField, visibleLists
} from "../health";
import { famName, fmtDate, fullName, live, norm, PARISHES, phoneDigits } from "../people";
import { zipLL } from "../geo";
import { canTextHere } from "../device";
import { patchHousehold, patchHouseholds, setHealthMark, useLive, useMe } from "./data";
import { Btn, Empty, inputClass, Note, Page, Panel, useRun } from "./ui";

const PAGE = 20;

export function HealthView({ clergy }: { clergy: boolean }) {
    const households = useLive<Household>(COLLECTIONS.households);
    const marksLive = useLive<HealthMark & { id: string }>(COLLECTIONS.health);
    // Servants can't read the intake queue, so don't even ask.
    const intake = useLive<Intake>(clergy ? COLLECTIONS.intake : null);

    const marks = useMemo(() => Object.fromEntries(marksLive.docs.map(m => [m.key, m])), [marksLive.docs]);
    const scan = useMemo(() => healthScan({ households: households.docs, marks, intake: clergy ? intake.docs : [] }),
        [households.docs, marks, intake.docs, clergy]);
    const groups = visibleLists(clergy);
    const total = groups.reduce((n, g) => n + g[2].reduce((m, l) => m + scan.L[l[0]].length, 0), 0);

    const error = households.error || marksLive.error || intake.error;
    return <Page title="Data Health"
                 sub="Missing, duplicate and questionable information across the directory. Lists update as soon as anything is fixed.">
        {error && <Empty>Couldn’t load the directory: {error}</Empty>}
        {households.loading ? <Empty>Loading…</Empty> : <>
            <Panel>
                <div className="flex flex-wrap items-center gap-4">
                    <div><div className="text-3xl font-bold">{scan.score}%</div><Note>directory complete</Note></div>
                    <div className="flex-1 min-w-40 h-3 rounded bg-surface-200 dark:bg-surface-800 overflow-hidden">
                        <div className="h-full bg-primary" style={{ width: scan.score + "%" }}/>
                    </div>
                    <Note>{total} open item{total === 1 ? "" : "s"}</Note>
                </div>
            </Panel>
            {groups.map(([gid, gtitle, lists]) => {
                const n = lists.reduce((a, l) => a + scan.L[l[0]].length, 0);
                return <section key={gid} className="flex flex-col gap-2">
                    <h2 className="text-lg font-semibold mt-2">{gtitle} <span className="text-sm opacity-60">{n}</span></h2>
                    {!n && <Note>Nothing here. Nice work.</Note>}
                    {lists.map(([id, title, desc]) => scan.L[id].length > 0 &&
                        <HealthList key={id} id={id} title={title} desc={desc} group={gid} scan={scan}
                                    claim={marks[claimKey(id)]} households={households.docs}/>)}
                </section>;
            })}
        </>}
    </Page>;
}

function HealthList({ id, title, desc, group, scan, claim, households }: {
    id: ListId; title: string; desc: string; group: GroupId; scan: HealthScan; claim?: HealthMark; households: Household[];
}) {
    const [all, setAll] = useState(false);
    const me = useMe();
    const run = useRun();
    const items = scan.L[id];
    return <details className="rounded-lg border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-900">
        <summary className="cursor-pointer px-4 py-3 flex flex-wrap items-center gap-2">
            <span className="font-medium">{title}</span>
            <span className="text-xs rounded-full px-2 py-0.5 bg-surface-200 dark:bg-surface-700">{items.length}</span>
            {claim && <span className="text-xs rounded px-2 py-0.5 bg-primary/10 text-primary">Claimed by {claim.by}</span>}
        </summary>
        <div className="px-4 pb-4 flex flex-col gap-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <Note>{desc}</Note>
                {claim
                    ? <Btn ghost onClick={() => run(() => setHealthMark(claimKey(id), null), "Released")}>Release</Btn>
                    : <Btn ghost onClick={() => run(() => setHealthMark(claimKey(id), { state: "claim", by: me.name }), "It’s yours")}>
                        I’ll take this list</Btn>}
            </div>
            <ul className="flex flex-col divide-y divide-surface-200 dark:divide-surface-700">
                {items.slice(0, all ? items.length : PAGE).map(it =>
                    <HealthRow key={it.key} it={it} list={id} group={group} scan={scan} households={households}/>)}
            </ul>
            {items.length > PAGE && !all && <div><Btn ghost onClick={() => setAll(true)}>Show all {items.length}</Btn></div>}
        </div>
    </details>;
}

function Who({ h, p }: { h?: Household; p?: Person }) {
    if (!h) return null;
    return <span>{p && <b>{fullName(p).trim()}</b>} <Note>{p ? "in " : ""}the {famName(h)} family</Note></span>;
}

function HealthRow({ it, list, group, scan, households }: {
    it: HealthItem; list: ListId; group: GroupId; scan: HealthScan; households: Household[];
}) {
    const me = useMe();
    const run = useRun();
    const navigate = useNavigate();
    const nav = useNavigationController();
    const snackbar = useSnackbarController();
    const c = hContact(it);
    const st = it.st && it.st.state !== "claim" ? it.st : null;
    const msg = () => hMsg(it, scan, me.name);

    // Texting or copying doesn't prove a message went out, so the item is only
    // marked "asked" when the person confirms it with "Mark as asked".
    const [reached, setReached] = useState(false);
    const textHere = canTextHere();

    const copy = async () => {
        const m = msg();
        let ok = false;
        try { await navigator.clipboard.writeText(m); ok = true; } catch { /* clipboard blocked */ }
        if (!ok) window.prompt("Copy this message:", m);
        else snackbar.open({ type: "info", message: "Message copied. Send it, then mark this as asked." });
        setReached(true);
    };

    const markAsked = () => run(() => setHealthMark(it.key, { state: "asked", by: me.name }), "Marked as asked");

    const merge = (keepFirst: boolean) => {
        const [kh, kp, dh, dp] = keepFirst ? [it.h!, it.p!, it.h2!, it.p2!] : [it.h2!, it.p2!, it.h!, it.p!];
        if (!window.confirm(`Keep ${fullName(kp).trim()} in the ${famName(kh)} family and remove the duplicate from the ${famName(dh)} family? Any details missing from the kept record are copied over.`)) return;
        run(() => patchHouseholds([kh.id, dh.id], me.email, hs => {
            const out: Record<string, Partial<Household>> = {};
            for (const r of mergeDuplicate(hs[kh.id], kp.id, hs[dh.id], dp.id))
                out[r.hid] = r.archived ? { people: r.people, archived: true } : { people: r.people };
            if (!Object.keys(out).length) throw new Error("One of these people has already been changed. Try again.");
            return out;
        }), "Merged");
    };

    return <li className="py-3 flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-0.5 min-w-48">
            {it.intake ? <span>{it.detail}</span> : <Who h={it.h} p={it.p}/>}
            {it.detail && !it.intake && <Note>{it.detail}</Note>}
            {it.h2 && <Who h={it.h2} p={it.p2}/>}
            {st?.state === "asked" && <Note>
                Asked {fmtDate(st.date)}{st.by ? " by " + st.by : ""} ·{" "}
                <button className="underline" onClick={() => run(() => setHealthMark(it.key, null))}>clear</button>
            </Note>}
        </div>
        <div className="flex flex-wrap items-center gap-2 max-sm:w-full">
            {list === "dupPerson" && it.p && it.p2 ? <>
                <Btn onClick={() => merge(true)}>Same person: keep first</Btn>
                <Btn ghost onClick={() => merge(false)}>Keep second</Btn>
            </> : list === "stale"
                ? <Btn ghost onClick={() => navigate((nav.basePath + "/directory/intake").replace(/\/+/g, "/"))}>Open intake</Btn>
                : <Fix it={it} households={households}/>}
            {group === "missing" && c.phone && it.h && <>
                {textHere && <a className="text-sm text-primary underline px-2"
                   href={"sms:" + phoneDigits(c.phone) + "?&body=" + encodeURIComponent(msg())}
                   onClick={() => setReached(true)}>
                    Text {c.first || ""}</a>}
                <Btn ghost onClick={copy} title="Copy a message asking for what’s missing">Copy message</Btn>
                {reached && st?.state !== "asked" && <Btn onClick={markAsked}>Mark as asked</Btn>}
            </>}
            {list !== "stale" && <Btn ghost onClick={() => run(() => setHealthMark(it.key, { state: "dismissed", by: me.name }))}>
                {dismissLabel(group)}</Btn>}
        </div>
    </li>;
}

/** The inline fix for an item, by kind. */
function Fix({ it, households }: { it: HealthItem; households: Household[] }) {
    const me = useMe();
    const run = useRun();
    const { h, p } = it;
    const [v, setV] = useState(() => (p && (it.fix === "dob" || it.fix === "phone" || it.fix === "email") ? String(p[it.fix] || "") : ""));
    const [a, setA] = useState({ street: h?.street || "", city: h?.city || "", state: h?.state || "IL", zip: h?.zip || "" });
    const [head, setHeadId] = useState("");
    if (!h) return null;

    const savePerson = (field: FixField, raw: string) => {
        const r = checkFix(field, raw);
        if ("error" in r) return run(async () => { throw new Error(r.error); });
        return run(() => patchHousehold(h.id, me.email, cur => {
            if (!(cur.people || []).some(x => x.id === p!.id)) throw new Error("That person is no longer in this family.");
            return { people: setPersonField(cur.people || [], p!.id, field, r.value) };
        }), "Saved");
    };

    if (p && (it.fix === "dob" || it.fix === "phone" || it.fix === "email")) {
        const field = it.fix;
        return <form className="flex gap-2 items-center max-sm:w-full" onSubmit={e => { e.preventDefault(); savePerson(field, v); }}>
            <input className={inputClass + " max-sm:flex-1 max-sm:min-w-0"} type={field === "dob" ? "date" : field === "phone" ? "tel" : "email"} value={v}
                   placeholder={field === "phone" ? "Phone" : field === "email" ? "Email" : ""}
                   aria-label={(field === "dob" ? "Birthday" : field === "phone" ? "Phone" : "Email") + " for " + fullName(p)}
                   onChange={e => setV(e.target.value)}/>
            <Btn type="submit">Save</Btn>
        </form>;
    }
    if (p && it.fix === "sex") return <>
        <Btn ghost onClick={() => savePerson("sex", "M")}>Male</Btn>
        <Btn ghost onClick={() => savePerson("sex", "F")}>Female</Btn>
    </>;
    if (it.fix === "sunday") return <>
        <Note>Whole family:</Note>
        {PARISHES.map(([k, label]) => <Btn key={k} ghost onClick={() => run(() => patchHousehold(h.id, me.email, cur =>
            ({ people: setFamilyParish(cur.people || [], k as Person["parish"]) })), "Saved")}>{label}</Btn>)}
    </>;
    if (it.fix === "addr") {
        const save = () => run(() => patchHousehold(h.id, me.email, cur => {
            if (!a.street.trim() || !a.zip.trim()) throw new Error("Enter the street and ZIP code.");
            const moved = a.zip.trim() !== String(cur.zip || "").trim() || norm(a.street) !== norm(cur.street) || cur.lat == null;
            const ll = moved ? zipLL(a.zip) : null;
            return {
                street: a.street.trim(), city: a.city.trim(), state: a.state.trim(), zip: a.zip.trim(),
                ...(ll ? { lat: ll.lat, lng: ll.lng, geoPrecision: ll.geoPrecision || "" } : {})
            };
        }), "Address saved");
        return <form className="flex flex-wrap gap-2 items-center" onSubmit={e => { e.preventDefault(); save(); }}>
            {(["street", "city", "state", "zip"] as const).map(k =>
                <input key={k} className={inputClass + (k === "street" ? " w-full sm:w-48" : k === "city" ? " w-32 max-sm:flex-1 max-sm:min-w-0" : " w-20")}
                       placeholder={k === "zip" ? "ZIP" : k[0].toUpperCase() + k.slice(1)} aria-label={k} value={a[k]}
                       onChange={e => setA({ ...a, [k]: e.target.value })}/>)}
            <Btn type="submit">Save</Btn>
        </form>;
    }
    if (it.fix === "open") {
        const ps = (households.find(x => x.id === h.id)?.people || h.people || []).filter(live);
        return <div className="flex gap-2 items-center max-sm:w-full">
            <select className={inputClass + " max-sm:flex-1 max-sm:min-w-0"} value={head} onChange={e => setHeadId(e.target.value)} aria-label="Head of household">
                <option value="">Choose the head…</option>
                {ps.map(x => <option key={x.id} value={x.id}>{fullName(x).trim()}</option>)}
            </select>
            <Btn disabled={!head} onClick={() => run(() => patchHousehold(h.id, me.email, cur =>
                ({ people: setHead(cur.people || [], head) })), "Saved")}>Make head</Btn>
        </div>;
    }
    return null;
}
