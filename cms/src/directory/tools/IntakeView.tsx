/** The intake queue: families waiting for clergy to review (clergy and admins only). */
import React, { useMemo, useState } from "react";
import type { Household, Intake } from "../types";
import { COLLECTIONS } from "../types";
import { findMatch } from "../matching";
import { addr, famLabel, famName, fmtDate, fullName, gradeLabel, parseGrade, relLabel } from "../people";
import { intakeAdd, intakeDismiss, intakeMerge, useLive, useMe } from "./data";
import { Btn, Empty, inputClass, Note, Page, Panel, phoneFull, useNotify, useRun } from "./ui";

export function IntakeView() {
    const households = useLive<Household>(COLLECTIONS.households);
    const intake = useLive<Intake>(COLLECTIONS.intake);
    const pending = useMemo(() => intake.docs.filter(d => d.status === "pending")
        .sort((a, b) => (b.receivedAt || "").localeCompare(a.receivedAt || "")), [intake.docs]);
    const families = useMemo(() => households.docs.filter(h => !h.archived)
        .sort((a, b) => famLabel(a).localeCompare(famLabel(b))), [households.docs]);

    return <Page title="Intake queue"
                 sub="New family forms wait here for your review. Nothing enters the directory until you approve it.">
        {(intake.error || households.error) && <Empty>Couldn’t load the queue: {intake.error || households.error}</Empty>}
        {intake.loading || households.loading ? <Empty>Loading…</Empty>
            : !pending.length ? <Empty>The queue is empty. Forms sent from the website and CSV imports sent for review show up here.</Empty>
                : pending.map(d => <Entry key={d.id} d={d} households={households.docs} families={families}/>)}
    </Page>;
}

function Entry({ d, households, families }: { d: Intake; households: Household[]; families: Household[] }) {
    const me = useMe();
    const run = useRun();
    const notify = useNotify();
    const match = useMemo(() => findMatch(d, households), [d, households]);
    const [target, setTarget] = useState(match?.id || "");
    const [busy, setBusy] = useState(false);
    const hh = d.household || {};
    const people = d.people || [];
    const go = async (fn: () => Promise<unknown>, ok: string) => { setBusy(true); await run(fn, ok || undefined); setBusy(false); };

    return <Panel title={((people[0] || {}).last || "New") + " family"}>
        <Note>
            {d.source ? d.source + ", " : ""}received {fmtDate(d.receivedAt)}
            {d.uid ? " · sent by a signed-in member, whose account will be linked" : ""}
        </Note>
        {addr(hh) && <div>{addr(hh)}{hh.unlisted ? " (unlisted)" : ""}</div>}
        <ul className="flex flex-col gap-1">
            {people.map((p, i) => <li key={p.id || i}>
                {fullName(p)} <Note>{relLabel(p)}{p.dob ? ", born " + fmtDate(p.dob) : ""}{(p.gradeOverride ?? "") !== "" ? ", grade: " + (gradeLabel(parseGrade(p.gradeOverride)) || p.gradeOverride) : ""}{p.phone ? ", " + p.phone : ""}{p.email ? ", " + p.email : ""}</Note>
                {(p.occupation || p.interests) && <Note>{[p.occupation && "Occupation: " + p.occupation, p.interests && "Interests: " + p.interests].filter(Boolean).join(" · ")}</Note>}
            </li>)}
        </ul>
        {d.note && <Note>Note: {d.note}</Note>}
        {match && <div className="rounded-md bg-amber-100 dark:bg-amber-900/40 px-3 py-2 text-sm">
            Possible match: the {famName(match)} family at {addr(match) || "no address"}. Check before adding as new.
        </div>}
        <div className="flex flex-wrap items-center gap-2">
            <Btn disabled={busy} onClick={() => go(() => intakeAdd(d, me.email), "Added as a new family")}>Add as new family</Btn>
            <select className={inputClass + " max-w-80 " + phoneFull} value={target} onChange={e => setTarget(e.target.value)} aria-label="Merge into">
                <option value="">Merge into existing family…</option>
                {families.map(h => <option key={h.id} value={h.id}>{famLabel(h)}</option>)}
            </select>
            <Btn ghost disabled={busy || !target} onClick={() => go(async () => {
                const { added, filled } = await intakeMerge(d, target, me.email);
                const count = (n: number) => `${n} ${n === 1 ? "person" : "people"}`;
                notify("Merged: " + ([added && `${count(added)} added`, filled && `missing details filled in for ${count(filled)}`]
                    .filter(Boolean).join(", ") || "nothing new to add"));
            }, "")}>Merge</Btn>
            <Btn danger disabled={busy} onClick={() => {
                if (window.confirm("Dismiss this form? It stays in the database but leaves the queue.")) go(() => intakeDismiss(d), "Dismissed");
            }}>Dismiss</Btn>
        </div>
    </Panel>;
}
