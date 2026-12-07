/** Pastoral visits: open follow-ups, families not visited, recent visits, and logging a visit. */
import React, { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useAuthController, useSnackbarController } from "@firecms/core";
import {
    Button,
    Checkbox,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    SearchableSelect,
    SearchableSelectItem,
    Select,
    SelectItem,
    Tab,
    Table,
    TableBody,
    TableCell,
    TableHeader,
    TableRow,
    Tabs,
    TextField,
    Typography
} from "@firecms/ui";
import { VISIT_TYPES, type VisitType } from "./types";
import {
    activeFamilies,
    addDays,
    address,
    type Family,
    familyLabel,
    familyName,
    fullName,
    isLiving,
    isOverdue,
    lastVisit,
    openFollowUps,
    recentVisits,
    todayDay,
    unvisited
} from "./metrics";
import { logVisit, markFollowUpDone, usePastoralData } from "./pastoralData";
import { Empty, FamilyLink, formatDay, LoadState, Overdue, Page, PRIVACY_NOTE } from "./pastoralUi";
import { StackLabel, stackOnSmall, TableBox, tap } from "./tools/ui";

type TabKey = "follow" | "unvisited" | "log";
const TABS: [TabKey, string][] = [["follow", "Open follow-ups"], ["unvisited", "Not visited in 12 months"], ["log", "Recent visits"]];
const WHOLE_FAMILY = "__family";

function LogVisitDialog({ families, householdId, onClose, onSaved }: {
    families: Family[];
    householdId: string;
    onClose: () => void;
    onSaved: () => void;
}) {
    const authController = useAuthController();
    const snackbar = useSnackbarController();
    const today = todayDay();
    const [hid, setHid] = useState(householdId);
    const [personId, setPersonId] = useState(WHOLE_FAMILY);
    const [type, setType] = useState<VisitType>("Home visit");
    const [date, setDate] = useState(today);
    const [notes, setNotes] = useState("");
    const [followUp, setFollowUp] = useState(false);
    const [followUpDate, setFollowUpDate] = useState(addDays(today, 14));
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState("");

    const choices = useMemo(() => activeFamilies(families)
        .map(f => f.household)
        .sort((a, b) => familyLabel(a).localeCompare(familyLabel(b))), [families]);
    const household = choices.find(h => h.id === hid);
    const people = (household?.people ?? []).filter(isLiving);

    async function save() {
        const email = authController.user?.email;
        if (!household) return setError("Choose a family.");
        if (!email) return setError("You need to be signed in with an email address.");
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return setError("Enter the date of the visit.");
        if (followUp && !/^\d{4}-\d{2}-\d{2}$/.test(followUpDate)) return setError("Enter a follow-up date.");
        setSaving(true);
        setError("");
        try {
            await logVisit({
                householdId: household.id,
                personId: personId === WHOLE_FAMILY ? "" : personId,
                type,
                date,
                notes,
                followUpDate: followUp ? followUpDate : undefined
            }, email);
            snackbar.open({ type: "success", message: `Visit logged for the ${familyName(household)} family.` });
            onSaved();
        } catch (e) {
            console.error(e);
            setError(`Couldn't save the visit: ${e instanceof Error ? e.message : String(e)}`);
        } finally {
            setSaving(false);
        }
    }

    return <Dialog open onOpenChange={open => !open && onClose()} maxWidth="lg">
        <DialogTitle>Log a visit</DialogTitle>
        <DialogContent className="flex flex-col gap-4">
            <SearchableSelect label="Family" value={hid} placeholder="Choose a family"
                              onValueChange={v => { setHid(v); setPersonId(WHOLE_FAMILY); }}>
                {choices.map(h => <SearchableSelectItem key={h.id} value={h.id}>{familyLabel(h)}</SearchableSelectItem>)}
            </SearchableSelect>
            <Select label="Person (optional)" value={personId} onValueChange={setPersonId} disabled={!household}>
                <SelectItem value={WHOLE_FAMILY}>Whole family</SelectItem>
                {people.map(p => <SelectItem key={p.id} value={p.id}>{fullName(p)}</SelectItem>)}
            </Select>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Select label="Type" value={type} onValueChange={v => setType(v as VisitType)}>
                    {VISIT_TYPES.map(t => <SelectItem key={t} value={t}>{t}</SelectItem>)}
                </Select>
                <TextField label="Date" type="date" value={date} onChange={e => setDate(e.target.value)}/>
            </div>
            <TextField label="Notes" multiline minRows={3} value={notes} onChange={e => setNotes(e.target.value)}/>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
                <label className="flex items-center gap-2 text-sm">
                    <Checkbox checked={followUp} onCheckedChange={setFollowUp}/>
                    Follow-up needed
                </label>
                {followUp && <TextField label="Follow up by" type="date" value={followUpDate}
                                        onChange={e => setFollowUpDate(e.target.value)}/>}
            </div>
            <Typography variant="caption" color="secondary">
                {PRIVACY_NOTE} The visit records that you logged it.
            </Typography>
            {error && <Typography variant="body2" color="error">{error}</Typography>}
        </DialogContent>
        <DialogActions>
            <Button variant="text" onClick={onClose}>Cancel</Button>
            <Button onClick={save} disabled={saving}>{saving ? "Saving…" : "Save visit"}</Button>
        </DialogActions>
    </Dialog>;
}

function Head({ children }: { children: React.ReactNode }) {
    return <TableHeader><TableRow>{children}</TableRow></TableHeader>;
}

export function VisitsView() {
    const { families, loading, error, reload } = usePastoralData();
    const snackbar = useSnackbarController();
    const [params, setParams] = useSearchParams();
    const tab = (TABS.some(([k]) => k === params.get("tab")) ? params.get("tab") : "follow") as TabKey;
    const [logFor, setLogFor] = useState<string | null>(null);
    const [marking, setMarking] = useState<string | null>(null);
    const today = todayDay();

    const lists = useMemo(() => families && {
        followUps: openFollowUps(families),
        unvisited: unvisited(families, today),
        recent: recentVisits(families)
    }, [families, today]);

    async function markDone(householdId: string, visitId: string) {
        setMarking(visitId);
        try {
            await markFollowUpDone(householdId, visitId);
            snackbar.open({ type: "success", message: "Follow-up marked done." });
            await reload();
        } catch (e) {
            console.error(e);
            snackbar.open({ type: "error", message: `Couldn't mark it done: ${e instanceof Error ? e.message : String(e)}` });
        } finally {
            setMarking(null);
        }
    }

    return <Page title="Pastoral visits"
                 subtitle={PRIVACY_NOTE}
                 action={<Button className={tap} onClick={() => setLogFor("")} disabled={!families}>Log a visit</Button>}>
        <Tabs value={tab} onValueChange={v => setParams(v === "follow" ? {} : { tab: v }, { replace: true })}>
            {TABS.map(([key, label]) => <Tab key={key} value={key} className={tap}>{label}</Tab>)}
        </Tabs>
        <LoadState loading={loading && !lists} error={error} onRetry={reload}/>

        {lists && tab === "follow" && (lists.followUps.length ? <TableBox><Table className={stackOnSmall}>
            <Head>
                <TableCell header>Family</TableCell>
                <TableCell header>Follow up by</TableCell>
                <TableCell header>Notes</TableCell>
                <TableCell header/>
            </Head>
            <TableBody>
                {lists.followUps.map(({ household, visit }) => <TableRow key={`${household.id}/${visit.id}`}>
                    <TableCell><FamilyLink household={household}>{familyName(household)}</FamilyLink></TableCell>
                    <TableCell><StackLabel>Follow up by</StackLabel>{isOverdue(visit, today) && <Overdue/>}{formatDay(visit.followUpDate) || "No date"}</TableCell>
                    <TableCell className="whitespace-pre-wrap"><StackLabel>Notes</StackLabel>{visit.notes}</TableCell>
                    <TableCell align="right">
                        <Button size="small" variant="outlined" className={tap} disabled={marking === visit.id}
                                onClick={() => markDone(household.id, visit.id)}>Mark done</Button>
                    </TableCell>
                </TableRow>)}
            </TableBody>
        </Table></TableBox> : <Empty>No open follow-ups.</Empty>)}

        {lists && tab === "unvisited" && (lists.unvisited.length ? <TableBox><Table className={stackOnSmall}>
            <Head>
                <TableCell header>Family</TableCell>
                <TableCell header>Address</TableCell>
                <TableCell header>Last visit</TableCell>
                <TableCell header/>
            </Head>
            <TableBody>
                {lists.unvisited.map(f => <TableRow key={f.household.id}>
                    <TableCell><FamilyLink household={f.household}>{familyName(f.household)}</FamilyLink></TableCell>
                    <TableCell><StackLabel>Address</StackLabel>{address(f.household)}</TableCell>
                    <TableCell><StackLabel>Last visit</StackLabel>{lastVisit(f.visits) ? formatDay(lastVisit(f.visits)) : "Never logged"}</TableCell>
                    <TableCell align="right">
                        <Button size="small" variant="outlined" className={tap} onClick={() => setLogFor(f.household.id)}>Log visit</Button>
                    </TableCell>
                </TableRow>)}
            </TableBody>
        </Table></TableBox> : <Empty>Every family has been visited in the last 12 months.</Empty>)}

        {lists && tab === "log" && (lists.recent.length ? <TableBox><Table className={stackOnSmall}>
            <Head>
                <TableCell header>Date</TableCell>
                <TableCell header>Family</TableCell>
                <TableCell header>Type</TableCell>
                <TableCell header>Notes</TableCell>
                <TableCell header>Logged by</TableCell>
            </Head>
            <TableBody>
                {lists.recent.map(({ household, visit }) => <TableRow key={`${household.id}/${visit.id}`}>
                    <TableCell>{formatDay(visit.date)}</TableCell>
                    <TableCell><FamilyLink household={household}>{familyName(household)}</FamilyLink></TableCell>
                    <TableCell><StackLabel>Type</StackLabel>{visit.type}</TableCell>
                    <TableCell className="whitespace-pre-wrap"><StackLabel>Notes</StackLabel>{visit.notes}</TableCell>
                    <TableCell className="max-lg:break-all"><StackLabel>Logged by</StackLabel>{visit.loggedBy}</TableCell>
                </TableRow>)}
            </TableBody>
        </Table></TableBox> : <Empty>No visits logged yet.</Empty>)}

        {families && logFor !== null && <LogVisitDialog families={families}
                                                         householdId={logFor}
                                                         onClose={() => setLogFor(null)}
                                                         onSaved={() => { setLogFor(null); reload(); }}/>}
    </Page>;
}
