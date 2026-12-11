/** Change requests: corrections suggested from other church apps, for clergy and admins to approve or reject. */
import React, { useMemo, useState } from "react";
import type { DirectoryRequest, Household, RequestField, RequestValues } from "../types";
import { COLLECTIONS } from "../types";
import { famName } from "../people";
import { changesAddress, checkValues, currentFor, REQUEST_FIELDS, sameValues } from "../requests";
import { requestApprove, requestReject, useLive, useMe } from "./data";
import { Btn, Empty, inputClass, Note, Page, Panel, phoneFull, useRun } from "./ui";

/** How many decided requests to list. Older ones stay in the database and the full backup. */
const DECIDED_SHOWN = 50;

const when = (t?: { toDate(): Date }) => t ? t.toDate().toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "just now";
const millis = (t?: { toDate(): Date }) => t ? t.toDate().getTime() : Date.now();
const shown = (v?: string) => v || "(blank)";
const fieldsIn = (v: RequestValues) => REQUEST_FIELDS.filter(([f]) => v[f] !== undefined);

export function RequestsView() {
    // shortcut: loads every request ever made; query by status once there are thousands.
    const requests = useLive<DirectoryRequest>(COLLECTIONS.requests);
    const households = useLive<Household>(COLLECTIONS.households);
    const byId = useMemo(() => new Map(households.docs.map(h => [h.id, h])), [households.docs]);
    // Requests about the same person sit together, oldest first.
    const pending = useMemo(() => requests.docs.filter(r => r.status === "pending")
        .sort((a, b) => a.personName.localeCompare(b.personName) || a.personId.localeCompare(b.personId) || millis(a.createdAt) - millis(b.createdAt)), [requests.docs]);
    const decided = useMemo(() => requests.docs.filter(r => r.status !== "pending")
        .sort((a, b) => millis(b.decidedAt) - millis(a.decidedAt)).slice(0, DECIDED_SHOWN), [requests.docs]);
    const error = requests.error || households.error;

    return <Page title={"Change requests" + (pending.length ? ` (${pending.length})` : "")}
                 sub="Corrections suggested from other church apps. Nothing changes in the directory until you approve it.">
        {error ? <Empty>Couldn’t load the requests: {error}</Empty>
            : requests.loading || households.loading ? <Empty>Loading…</Empty>
                : <>
                    {pending.length ? pending.map(r => <Request key={r.id} r={r} h={byId.get(r.hid)}/>)
                        : <Empty>Nothing is waiting for review.</Empty>}
                    {decided.length > 0 && <Panel title="Decided">
                        <ul className="flex flex-col divide-y divide-surface-200 dark:divide-surface-700">
                            {decided.map(r => <Decided key={r.id} r={r}/>)}
                        </ul>
                    </Panel>}
                </>}
    </Page>;
}

const Sent = ({ r }: { r: DirectoryRequest }) =>
    <Note>Reported by {r.reportedBy} through {r.app}, {when(r.createdAt)}</Note>;

function Request({ r, h }: { r: DirectoryRequest; h?: Household }) {
    const me = useMe();
    const run = useRun();
    const [values, setValues] = useState<RequestValues>(r.changes);
    const [editing, setEditing] = useState(false);
    const [busy, setBusy] = useState(false);
    const now = currentFor(h, r.personId, r.changes);
    const moved = !!now && !sameValues(now, r.before);
    const linked = !!h?.people?.find(p => p.id === r.personId)?.uid;
    const go = async (fn: () => Promise<unknown>, ok: string) => { setBusy(true); await run(fn, ok); setBusy(false); };

    const approve = () => {
        if (!now) return;
        if (moved && !window.confirm("The directory changed after this was sent. Replace what it holds now?")) return;
        go(async () => requestApprove(r.id, checkValues(values), now, me.email), "Approved and saved to the directory");
    };
    const reject = () => {
        const reason = window.prompt("Reject this correction? You can say why; the app that sent it can see the reason.", "");
        if (reason !== null) go(() => requestReject(r.id, reason.slice(0, 500), me.email), "Rejected");
    };

    return <Panel title={r.personName + (h ? `, ${famName(h)} family` : "")}>
        <dl className="flex flex-col gap-2">
            {fieldsIn(r.changes).map(([f, label]) => <div key={f} className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <dt className="text-sm text-text-secondary dark:text-text-secondary-dark w-16">{label}</dt>
                <dd className="flex flex-wrap items-center gap-2">
                    <span className="sr-only">Now:</span>
                    <span className="line-through text-text-secondary dark:text-text-secondary-dark">{shown(now ? now[f] : r.before[f])}</span>
                    <span aria-hidden="true">→</span>
                    <span className="sr-only">Suggested:</span>
                    {editing ? <input className={inputClass + " " + phoneFull} value={values[f]} aria-label={label} maxLength={300}
                                      onChange={e => setValues(v => ({ ...v, [f as RequestField]: e.target.value }))}/>
                        : <b>{shown(values[f])}</b>}
                </dd>
            </div>)}
        </dl>
        {r.note && <div>“{r.note}”</div>}
        <Sent r={r}/>
        {changesAddress(r.changes) && <Note>The address is the whole family’s, so this changes it for everyone in it.{h?.unlisted ? " This family is unlisted." : ""}</Note>}
        {!now && <Warning>This person is no longer in that family, so this can only be rejected.</Warning>}
        {moved && <Warning>The directory changed after this was sent. Then it said: {fieldsIn(r.before).map(([f]) => shown(r.before[f])).join(", ")}.</Warning>}
        {values.email && !linked && <Warning>Whoever signs in to the website with this email is linked to this person and can see the family’s
            page. Make sure the address is really theirs.</Warning>}
        <div className="flex flex-wrap items-center gap-2">
            <Btn disabled={busy || !now} onClick={approve}>{editing ? "Save and approve" : "Approve"}</Btn>
            <Btn ghost disabled={busy || !now} onClick={() => { setValues(r.changes); setEditing(!editing); }}>{editing ? "Cancel edit" : "Edit first"}</Btn>
            <Btn danger disabled={busy} onClick={reject}>Reject</Btn>
        </div>
    </Panel>;
}

const Warning = ({ children }: { children: React.ReactNode }) =>
    <div className="rounded-md bg-amber-100 dark:bg-amber-900/40 px-3 py-2 text-sm">{children}</div>;

function Decided({ r }: { r: DirectoryRequest }) {
    const to = r.applied ?? r.changes, from = r.replaced ?? r.before;
    return <li className="py-2 flex flex-col">
        <span><b>{r.personName}</b>: {fieldsIn(to).map(([f, label]) => `${label} ${shown(from[f])} → ${shown(to[f])}`).join("; ")}</span>
        <Note>{r.status === "approved" ? "Approved" : "Rejected"} by {r.decidedBy}, {when(r.decidedAt)}{r.reason ? `: ${r.reason}` : ""}</Note>
        <Sent r={r}/>
    </li>;
}
