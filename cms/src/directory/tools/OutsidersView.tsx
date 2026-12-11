/** People visited or given communion who have no record in the directory yet (clergy and admins only). */
import React, { useMemo, useState } from "react";
import { useNavigationController, useSideEntityController } from "@firecms/core";
import type { Household, Outsider } from "../types";
import { COLLECTIONS } from "../types";
import { outsiderSummary } from "../outsiders";
import { addr, famName, fmtPhone } from "../people";
import { outsiderAdd, outsiderCreate, outsiderLink, outsiderStatus, useLive, useMe } from "./data";
import { FamilyPicker } from "./FamilyPicker";
import { Btn, Empty, inputClass, Note, Page, Panel, phoneFull, useRun } from "./ui";

const link = "text-primary hover:underline";

export function OutsidersView() {
    const households = useLive<Household>(COLLECTIONS.households);
    const outsiders = useLive<Outsider>(COLLECTIONS.outsiders);
    const navigation = useNavigationController();
    const sideEntity = useSideEntityController();
    const run = useRun();

    const families = useMemo(() => households.docs.filter(h => !h.archived), [households.docs]);
    const open = useMemo(() => outsiders.docs.filter(o => (o.status || "open") === "open")
        .sort((a, b) => (b.events?.length || 0) - (a.events?.length || 0) || a.name.localeCompare(b.name)), [outsiders.docs]);
    const resolved = useMemo(() => outsiders.docs.filter(o => (o.status || "open") !== "open")
        .sort((a, b) => (b.resolvedAt || "").localeCompare(a.resolvedAt || "")), [outsiders.docs]);

    const openFamily = (entityId: string) => {
        const collection = navigation.getCollection(COLLECTIONS.households);
        if (collection) sideEntity.open({ path: COLLECTIONS.households, entityId, collection });
    };

    const error = outsiders.error || households.error;
    return <Page title="Not in the directory"
                 sub="People you’ve visited or given communion to who don’t have a record yet. Their visits move into the directory when you add or link them.">
        {error && <Empty>Couldn’t load the list: {error}</Empty>}
        <NewOutsider/>
        {outsiders.loading || households.loading ? <Empty>Loading…</Empty> : !error && <>
            {open.length ? open.map(o => <Entry key={o.id} o={o} families={families} onAdded={openFamily}/>)
                : <Empty>Everyone is accounted for.</Empty>}
            {resolved.length > 0 && <details className="text-sm">
                <summary className="cursor-pointer py-2">Resolved ({resolved.length})</summary>
                <ul className="flex flex-col divide-y divide-surface-200 dark:divide-surface-700">
                    {resolved.map(o => {
                        const h = households.docs.find(x => x.id === o.hid);
                        return <li key={o.id} className="py-2.5 flex flex-wrap items-center justify-between gap-3">
                            <span>{o.name} <Note>{o.status === "dismissed" ? "Not a parishioner"
                                : h ? <>{o.status === "added" ? "Added as the " : "Linked to the "}
                                    <button type="button" className={link} onClick={() => openFamily(h.id)}>{famName(h)} family</button></>
                                    : "Resolved"}</Note></span>
                            {/* Only dismissed entries: the others' visits are already on a family, and adding twice would duplicate them. */}
                            {o.status === "dismissed" && <Btn ghost onClick={() => run(() => outsiderStatus(o.id, "open"), "Moved back")}>Move back</Btn>}
                        </li>;
                    })}
                </ul>
            </details>}
        </>}
    </Page>;
}

/** Add someone to the list by hand. */
function NewOutsider() {
    const me = useMe();
    const run = useRun();
    const [v, setV] = useState({ name: "", phone: "", note: "" });
    const [busy, setBusy] = useState(false);
    const submit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!v.name.trim()) return;
        setBusy(true);
        if (await run(() => outsiderAdd(v, me.name), "Added to the list")) setV({ name: "", phone: "", note: "" });
        setBusy(false);
    };
    const field = (key: keyof typeof v, label: string, max: number, className: string, type = "text") =>
        <input type={type} value={v[key]} maxLength={max} placeholder={label} aria-label={label}
               onChange={e => setV({ ...v, [key]: e.target.value })} className={`${inputClass} ${phoneFull} ${className}`}/>;
    return <form onSubmit={submit} className="flex flex-wrap items-center gap-2">
        {field("name", "Name", 200, "w-56")}
        {field("phone", "Phone (optional)", 50, "w-44", "tel")}
        {field("note", "Note (optional)", 2000, "flex-1 min-w-[200px]")}
        <Btn type="submit" disabled={busy || !v.name.trim()}>Add</Btn>
    </form>;
}

function Entry({ o, families, onAdded }: { o: Outsider; families: Household[]; onAdded: (hid: string) => void }) {
    const me = useMe();
    const run = useRun();
    const [target, setTarget] = useState("");
    const [busy, setBusy] = useState(false);
    const go = async (fn: () => Promise<unknown>, ok: string) => { setBusy(true); await run(fn, ok); setBusy(false); };
    const about = [o.source, outsiderSummary(o), o.street || o.city ? addr(o) : ""].filter(Boolean).join(" · ");
    const n = o.events?.length || 0;

    const linkTo = () => {
        const h = families.find(x => x.id === target);
        if (!h) return;
        const visits = n ? ` Their ${n === 1 ? "visit" : `${n} visits`} will move to that family.` : "";
        if (window.confirm(`Link ${o.name} to the ${famName(h)} family?${visits}`))
            go(() => outsiderLink(o.id, h.id, me.email), `Linked to the ${famName(h)} family`);
    };

    return <Panel title={o.name}>
        {about && <Note>{about}</Note>}
        {o.phone && <a className={link + " text-sm self-start"} href={`tel:${o.phone}`}>{fmtPhone(o.phone)}</a>}
        {o.note && <p className="text-sm whitespace-pre-wrap">{o.note}</p>}
        <div className="flex flex-wrap items-center gap-2">
            <Btn disabled={busy} onClick={() => go(async () => onAdded(await outsiderCreate(o.id, me.email)),
                "Added. Check the name and add anyone else in the household.")}>Add to directory</Btn>
            <FamilyPicker families={families} value={target} onChange={setTarget} placeholder="Or link to a family…"/>
            <Btn ghost disabled={busy || !target} onClick={linkTo}>Link</Btn>
            <Btn ghost disabled={busy} onClick={() => go(() => outsiderStatus(o.id, "dismissed"), "Marked as not a parishioner")}>Not a parishioner</Btn>
        </div>
    </Panel>;
}
