/**
 * Member activity: website sign-ins waiting for clergy, and recent links.
 * Clergy and admins only. Everything comes from the website's clergy endpoint
 * (see memberActivity.ts); the CMS never reads the member records itself.
 */
import React, { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { CircularProgressCenter, useSnackbarController } from "@firecms/core";
import {
    Alert,
    Button,
    Chip,
    Tab,
    Table,
    TableBody,
    TableCell,
    TableHeader,
    TableRow,
    Tabs,
    Typography
} from "@firecms/ui";
import { doc, getDoc, getFirestore } from "firebase/firestore";
import { relationEnum } from "./families";
import {
    canUndo,
    type ClergyAction,
    type ClergyActivity,
    formatWhen,
    howLinked,
    type JoinRequest,
    waitingCount
} from "./memberActivity";
import { Empty, FamilyLink, Page, Panel } from "./pastoralUi";
import type { Household } from "./types";
import { COLLECTIONS } from "./types";
import { useClergy } from "./useClergy";
import { phoneFull, StackLabel, stackOnSmall, TableBox, tap } from "./tools/ui";

type TabKey = "decide" | "recent";

const family = (hid: string) => ({ id: hid }) as Household;

function Head({ children }: { children: React.ReactNode }) {
    return <TableHeader><TableRow>{children}</TableRow></TableHeader>;
}

function Who({ name, email }: { name: string; email: string }) {
    return <div className="flex flex-col">
        <span className="font-medium">{name || email}</span>
        {name && <span className="text-xs text-surface-600 dark:text-surface-400">{email}</span>}
    </div>;
}

/** Saved family names for the notices, which carry only the family's id. */
function useFamilyNames(hids: string[]) {
    const [names, setNames] = useState<Record<string, string>>({});
    const key = [...new Set(hids)].sort().join(",");
    useEffect(() => {
        const missing = key ? key.split(",").filter(hid => !(hid in names)) : [];
        if (!missing.length) return;
        let live = true;
        Promise.all(missing.map(async hid => {
            const snap = await getDoc(doc(getFirestore(), COLLECTIONS.households, hid)).catch(() => null);
            return [hid, snap?.exists() ? String(snap.get("familyName") || "Family") : "Family not found"] as const;
        })).then(found => { if (live) setNames(n => ({ ...n, ...Object.fromEntries(found) })); });
        return () => { live = false; };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [key]);
    return names;
}

const JOIN_RELATIONS = Object.entries(relationEnum).filter(([r]) => r !== "head" && r !== "spouse");

/** Approving a join request needs a place in the family: a listed adult, or a new person with a relation. */
function JoinChoice({ request, value, onChange, disabled }: {
    request: JoinRequest; value: string; onChange: (v: string) => void; disabled: boolean;
}) {
    return <select aria-label={`Where ${request.first} ${request.last} goes in the family`}
                   className={"h-8 max-w-56 rounded border border-surface-300 dark:border-surface-700 bg-transparent px-2 text-sm " + tap + " " + phoneFull}
                   value={value} disabled={disabled} onChange={e => onChange(e.target.value)}>
        <option value="">Choose who they are…</option>
        {request.people.length > 0 && <optgroup label="Already listed">
            {request.people.map(p => <option key={p.id} value={`person:${p.id}`}>{p.name}</option>)}
        </optgroup>}
        <optgroup label="Add as a new person">
            {JOIN_RELATIONS.map(([r, label]) => <option key={r} value={`relation:${r}`}>{label}</option>)}
        </optgroup>
    </select>;
}

export function MemberActivityView() {
    const clergy = useClergy();
    const snackbar = useSnackbarController();
    const [params, setParams] = useSearchParams();
    const tab: TabKey = params.get("tab") === "recent" ? "recent" : "decide";
    const [data, setData] = useState<ClergyActivity | null>(null);
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [actionError, setActionError] = useState<string | null>(null);
    const [busy, setBusy] = useState<string | null>(null);
    const [joinChoices, setJoinChoices] = useState<Record<string, string>>({});

    const load = useCallback(async () => {
        setLoading(true);
        try {
            const next = await clergy<ClergyActivity>();
            setData({
                events: next.events ?? [],
                nameMatches: next.nameMatches ?? [],
                joinRequests: next.joinRequests ?? [],
                transferRequests: next.transferRequests ?? []
            });
            setLoadError(null);
        } catch (e) {
            setLoadError(e instanceof Error ? e.message : String(e));
        } finally {
            setLoading(false);
        }
    }, [clergy]);

    useEffect(() => { void load(); }, [load]);

    const names = useFamilyNames(data?.events.map(e => e.hid) ?? []);

    /** Runs one decision, then reloads whatever happened. */
    async function act(key: string, action: ClergyAction, done: string) {
        setBusy(key);
        setActionError(null);
        try {
            await clergy(action);
            snackbar.open({ type: "success", message: done });
        } catch (e) {
            const message = e instanceof Error ? e.message : String(e);
            setActionError(message);
            snackbar.open({ type: "error", message });
        } finally {
            await load();
            setBusy(null);
        }
    }

    function decideJoin(r: JoinRequest, approve: boolean) {
        if (!approve) return act(`join:${r.id}`, { joinRequest: { id: r.id, approve: false } }, "Join request declined.");
        const [kind, value] = (joinChoices[r.id] ?? "").split(":");
        const choice = kind === "person" ? { personId: value } : { relation: value };
        return act(`join:${r.id}`, { joinRequest: { id: r.id, approve: true, ...choice } }, "Approved. They're linked to the family.");
    }

    const waiting = data ? waitingCount(data) : 0;

    return <Page title="Member activity"
                 subtitle="Website sign-ins: decisions waiting in families with no account holder, and recent links. Clergy and admins only."
                 action={<Button variant="text" className={tap} onClick={() => void load()} disabled={loading}>Refresh</Button>}>
        <Tabs value={tab} onValueChange={v => setParams(v === "decide" ? {} : { tab: v }, { replace: true })}>
            <Tab value="decide" className={tap}>{`Needs a decision${waiting ? ` (${waiting})` : ""}`}</Tab>
            <Tab value="recent" className={tap}>Recent links</Tab>
        </Tabs>

        {loadError && <Alert color="error" action={<Button size="small" variant="text" onClick={() => void load()}>Try again</Button>}>
            Couldn't load member activity: {loadError}
        </Alert>}
        {actionError && <Alert color="warning" onDismiss={() => setActionError(null)}>
            That didn't go through: {actionError}
        </Alert>}
        {loading && !data && !loadError && <CircularProgressCenter/>}

        {data && tab === "decide" && <>
            {waiting === 0 && <Empty>Nothing is waiting. Families with an account holder decide their own requests on the website.</Empty>}

            {data.nameMatches.length > 0 && <Panel title="Is this them? (name matches)">
                <Typography variant="caption" color="secondary">
                    These people signed in with no email match, and their name matches one person in a family with no account holder.
                    Approved, they're linked to that person and become the family's account holder.
                </Typography>
                <TableBox><Table className={stackOnSmall}>
                    <Head>
                        <TableCell header>Signed in as</TableCell>
                        <TableCell header>Suggested as</TableCell>
                        <TableCell header>Family</TableCell>
                        <TableCell header>When</TableCell>
                        <TableCell header/>
                    </Head>
                    <TableBody>
                        {data.nameMatches.map(m => <TableRow key={m.id}>
                            <TableCell><Who name={m.name} email={m.email}/></TableCell>
                            <TableCell><StackLabel>Suggested as</StackLabel>{m.personName}{m.transfer && <span className="text-xs opacity-70"> (head or spouse)</span>}</TableCell>
                            <TableCell><StackLabel>Family</StackLabel><FamilyLink household={family(m.hid)}>{m.familyName}</FamilyLink></TableCell>
                            <TableCell><StackLabel>When</StackLabel>{formatWhen(m.createdAt)}</TableCell>
                            <TableCell align="right">
                                <div className="flex justify-end max-lg:justify-start gap-2">
                                    <Button size="small" className={tap} disabled={busy !== null}
                                            onClick={() => act(`match:${m.id}`, { nameMatch: { id: m.id, approve: true } }, `Approved. ${m.name || m.email} is linked as ${m.personName}.`)}>
                                        Approve
                                    </Button>
                                    <Button size="small" variant="outlined" color="error" className={tap} disabled={busy !== null}
                                            onClick={() => act(`match:${m.id}`, { nameMatch: { id: m.id, approve: false } }, "Declined. They won't be suggested as that person again.")}>
                                        Decline
                                    </Button>
                                </div>
                            </TableCell>
                        </TableRow>)}
                    </TableBody>
                </Table></TableBox>
            </Panel>}

            {data.joinRequests.length > 0 && <Panel title="Join requests">
                <Typography variant="caption" color="secondary">
                    These people asked to join a parent's family, which has no account holder yet. Approved, they're linked
                    (or added) and become the family's account holder.
                </Typography>
                <TableBox><Table className={stackOnSmall}>
                    <Head>
                        <TableCell header>Who</TableCell>
                        <TableCell header>Parent's email</TableCell>
                        <TableCell header>Family</TableCell>
                        <TableCell header>When</TableCell>
                        <TableCell header/>
                    </Head>
                    <TableBody>
                        {data.joinRequests.map(r => <TableRow key={r.id}>
                            <TableCell><Who name={`${r.first} ${r.last}`.trim()} email={r.email}/></TableCell>
                            <TableCell className="max-lg:break-all"><StackLabel>Parent's email</StackLabel>{r.parentEmail}</TableCell>
                            <TableCell>
                                <StackLabel>Family</StackLabel>
                                <FamilyLink household={family(r.hid)}>{r.familyName}</FamilyLink>
                                {r.archived && <> <Chip size="small" colorScheme="orangeLighter">Archived</Chip></>}
                            </TableCell>
                            <TableCell><StackLabel>When</StackLabel>{formatWhen(r.createdAt)}</TableCell>
                            <TableCell align="right">
                                <div className="flex flex-wrap justify-end max-lg:justify-start items-center gap-2">
                                    {!r.archived && <JoinChoice request={r} value={joinChoices[r.id] ?? ""} disabled={busy !== null}
                                                                onChange={v => setJoinChoices(c => ({ ...c, [r.id]: v }))}/>}
                                    {!r.archived && <Button size="small" className={tap} disabled={busy !== null || !joinChoices[r.id]}
                                                            onClick={() => decideJoin(r, true)}>Approve</Button>}
                                    <Button size="small" variant="outlined" color="error" className={tap} disabled={busy !== null}
                                            onClick={() => decideJoin(r, false)}>Decline</Button>
                                </div>
                            </TableCell>
                        </TableRow>)}
                    </TableBody>
                </Table></TableBox>
            </Panel>}

            {data.transferRequests.length > 0 && <Panel title="Head or spouse claims">
                <Typography variant="caption" color="secondary">
                    These people used an invite and said they're the head or spouse, and the family no longer has an account
                    holder to decide. Approved, they're linked to that person and become the account holder.
                </Typography>
                <TableBox><Table className={stackOnSmall}>
                    <Head>
                        <TableCell header>Who</TableCell>
                        <TableCell header>Says they're</TableCell>
                        <TableCell header>Family</TableCell>
                        <TableCell header>When</TableCell>
                        <TableCell header/>
                    </Head>
                    <TableBody>
                        {data.transferRequests.map(r => <TableRow key={r.id}>
                            <TableCell className="max-lg:break-all">{r.email}</TableCell>
                            <TableCell><StackLabel>Says they're</StackLabel>{r.personName}</TableCell>
                            <TableCell>
                                <StackLabel>Family</StackLabel>
                                <FamilyLink household={family(r.hid)}>{r.familyName}</FamilyLink>
                                {r.archived && <> <Chip size="small" colorScheme="orangeLighter">Archived</Chip></>}
                            </TableCell>
                            <TableCell><StackLabel>When</StackLabel>{formatWhen(r.createdAt)}</TableCell>
                            <TableCell align="right">
                                <div className="flex justify-end max-lg:justify-start gap-2">
                                    {!r.archived && <Button size="small" className={tap} disabled={busy !== null}
                                                            onClick={() => act(`transfer:${r.id}`, { transferRequest: { id: r.id, approve: true } }, `Approved. ${r.email} is linked as ${r.personName}.`)}>
                                        Approve
                                    </Button>}
                                    <Button size="small" variant="outlined" color="error" className={tap} disabled={busy !== null}
                                            onClick={() => act(`transfer:${r.id}`, { transferRequest: { id: r.id, approve: false } }, "Declined. Nothing changed.")}>
                                        Decline
                                    </Button>
                                </div>
                            </TableCell>
                        </TableRow>)}
                    </TableBody>
                </Table></TableBox>
            </Panel>}
        </>}

        {data && tab === "recent" && (data.events.length ? <TableBox><Table className={stackOnSmall}>
            <Head>
                <TableCell header>When</TableCell>
                <TableCell header>Who</TableCell>
                <TableCell header>Family</TableCell>
                <TableCell header>How</TableCell>
                <TableCell header>By</TableCell>
                <TableCell header/>
            </Head>
            <TableBody>
                {data.events.map(e => <TableRow key={e.id} className={e.undone ? "opacity-60" : undefined}>
                    <TableCell>{formatWhen(e.at)}</TableCell>
                    <TableCell><Who name={e.name} email={e.email}/></TableCell>
                    <TableCell><StackLabel>Family</StackLabel><FamilyLink household={family(e.hid)}>{names[e.hid] ?? "…"}</FamilyLink></TableCell>
                    <TableCell><StackLabel>How</StackLabel>{howLinked(e.type)}</TableCell>
                    <TableCell className="max-lg:break-all"><StackLabel>By</StackLabel>{e.by === e.email ? "Themselves" : e.by}</TableCell>
                    <TableCell align="right">
                        {e.undone
                            ? <Chip size="small" colorScheme="grayLighter">Undone</Chip>
                            : canUndo(e)
                                ? <Button size="small" variant="outlined" className={tap} disabled={busy !== null}
                                          onClick={() => {
                                              if (!window.confirm(`Unlink ${e.name || e.email}'s website account from this family? The person stays in the directory.`)) return;
                                              void act(`undo:${e.id}`, { undo: e.id }, `Undone. ${e.name || e.email}'s account is no longer linked.`);
                                          }}>
                                    Undo
                                </Button>
                                : null}
                    </TableCell>
                </TableRow>)}
            </TableBody>
        </Table></TableBox> : <Empty>No member has linked yet.</Empty>)}
    </Page>;
}
