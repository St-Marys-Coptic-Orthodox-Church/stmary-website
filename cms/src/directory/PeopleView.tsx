import React, { useMemo, useState } from "react";
import { useNavigationController, useSideEntityController } from "@firecms/core";
import { Table, TableBody, TableCell, TableHeader, TableRow } from "@firecms/ui";
import type { Household, Tier } from "./types";
import { COLLECTIONS, RANKS, TIERS } from "./types";
import { BANDS, fmtPhone, fullName, gradeLabel, live, PARISHES, parishName, STATUSES, statName } from "./people";
import { ageAndGrade, emptyPeopleFilter, filterPeople, type PeopleFilter } from "./peopleList";
import type { Member } from "./sublists";
import { setTiers, useLive, useLiveTiers } from "./tools/data";
import { Btn, Empty, inputClass, Page, StackLabel, stackOnSmall, TableBox, tap, useRun } from "./tools/ui";

// The People page: one row per person, with filters. Clergy and admins can also set
// engagement tiers here, one at a time or for everyone ticked. Click a name to open the family.

const PAGE = 100;
const GRADES = Array.from({ length: 14 }, (_, i) => i - 1);
const CLEAR = "clear";

const keyOf = ({ p, h }: Member) => h.id + ":" + p.id;
const link = "text-primary hover:underline";
const none = <span className="text-text-disabled dark:text-text-disabled-dark">None</span>;

export function PeopleView({ clergy }: { clergy: boolean }) {
    const { docs, loading, error } = useLive<Household>(COLLECTIONS.households);
    const { tiers, error: tierError } = useLiveTiers(clergy);
    const navigation = useNavigationController();
    const sideEntity = useSideEntityController();
    const run = useRun();
    const [f, setF] = useState<PeopleFilter>(emptyPeopleFilter);
    const [limit, setLimit] = useState(PAGE);
    const [ticked, setTicked] = useState<Set<string>>(new Set());
    const [bulk, setBulk] = useState("");
    const [busy, setBusy] = useState(false);

    const rows = useMemo(() => filterPeople(docs, f, tiers ?? {}), [docs, f, tiers]);
    // Tiers don't apply to people who reposed or moved away. Only people who match the
    // filters now are changed, never someone ticked earlier and since filtered out.
    const canTier = useMemo(() => rows.filter(r => live(r.p)), [rows]);
    const chosen = canTier.filter(r => ticked.has(keyOf(r)));

    const set = (patch: Partial<PeopleFilter>) => { setF(prev => ({ ...prev, ...patch })); setLimit(PAGE); };
    const tick = (keys: string[], on: boolean) => setTicked(prev => {
        const next = new Set(prev);
        for (const k of keys) if (on) next.add(k); else next.delete(k);
        return next;
    });
    const openFamily = (entityId: string) => {
        const collection = navigation.getCollection(COLLECTIONS.households);
        if (collection) sideEntity.open({ path: COLLECTIONS.households, entityId, collection });
    };
    const save = async (who: Member[], tier: Tier, ok: string) => {
        setBusy(true);
        const saved = await run(() => setTiers(who.map(({ p, h }) => ({ hid: h.id, pid: p.id })), tier), ok);
        setBusy(false);
        return saved;
    };
    const applyBulk = async () => {
        const tier = (bulk === CLEAR ? "" : bulk) as Tier;
        const n = `${chosen.length} ${chosen.length === 1 ? "person" : "people"}`;
        if (!window.confirm(tier ? `Set ${n} to ${tier}?` : `Clear the engagement tier of ${n}?`)) return;
        if (await save(chosen, tier, `Saved for ${n}`)) { setTicked(new Set()); setBulk(""); }
    };

    const select = (key: keyof PeopleFilter, name: string, any: string, options: [string, string][]) =>
        <select className={inputClass} value={f[key]} onChange={e => set({ [key]: e.target.value })} aria-label={name}>
            <option value="">{any}</option>
            {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>;

    return <Page title="People" sub={loading ? "Loading…" : `${rows.length} shown`}>
        <div className="flex flex-wrap items-center gap-2">
            <input type="search" value={f.q} onChange={e => set({ q: e.target.value })} aria-label="Search people"
                   placeholder="Search name, phone, occupation, interest" className={inputClass + " flex-1 min-w-[220px]"}/>
            {select("status", "Status", "Living members", STATUSES)}
            {clergy && select("tier", "Engagement tier", "Any tier", [["unset", "Not yet set"], ...TIERS.map((t): [string, string] => [t, t])])}
            {select("band", "Age group", "Any age", [...BANDS.map((b): [string, string] => [b, b]), ["unknown", "Age unknown"]])}
            {select("grade", "Grade", "Any grade", GRADES.map((g): [string, string] => [String(g), gradeLabel(g) + (g > 0 ? " grade" : "")]))}
            {select("sex", "Sex", "Any sex", [["M", "Male"], ["F", "Female"]])}
            {select("parish", "Sunday church", "Any Sunday church", [...PARISHES, ["unset", "Not set"]])}
            {select("rank", "Deacon rank", "Any rank", [["any", "Any deacon rank"], ...RANKS.filter(Boolean).map((r): [string, string] => [r, r])])}
        </div>
        {error && <Empty>Couldn’t load people: {error}</Empty>}
        {tierError && <Empty>Couldn’t load engagement tiers: {tierError}</Empty>}
        {clergy && tiers && canTier.length > 0 && <div className="flex flex-wrap items-center gap-3 text-sm">
            <label className="inline-flex items-center gap-2">
                <input type="checkbox" checked={chosen.length === canTier.length}
                       onChange={e => tick(canTier.map(keyOf), e.target.checked)}/>
                Select all {canTier.length}
            </label>
            <span className="text-text-secondary dark:text-text-secondary-dark">{chosen.length} selected</span>
            <select className={inputClass} value={bulk} onChange={e => setBulk(e.target.value)} aria-label="Tier for the selected people">
                <option value="">Set tier for selected…</option>
                {TIERS.map(t => <option key={t} value={t}>{t}</option>)}
                <option value={CLEAR}>Clear tier</option>
            </select>
            <Btn disabled={busy || !bulk || !chosen.length} onClick={applyBulk}>Apply</Btn>
        </div>}
        {!loading && !error && !rows.length && <Empty>Nobody matches these filters.</Empty>}
        {rows.length > 0 && <TableBox><Table className={stackOnSmall}>
            <TableHeader>
                <TableCell header>Name</TableCell>
                <TableCell header>Phone</TableCell>
                <TableCell header>City</TableCell>
                <TableCell header>Age and grade</TableCell>
                <TableCell header>Status</TableCell>
                <TableCell header>Sundays</TableCell>
                {clergy && <TableCell header>Tier</TableCell>}
            </TableHeader>
            <TableBody>
                {rows.slice(0, limit).map(r => {
                    const { p, h } = r, k = keyOf(r), name = fullName(p).trim() || "Unnamed";
                    return <TableRow key={k}>
                        <TableCell><span className="inline-flex items-center gap-3">
                            {clergy && <input type="checkbox" checked={ticked.has(k)} disabled={!live(p)} aria-label={`Select ${name}`}
                                              onChange={e => tick([k], e.target.checked)}/>}
                            <button type="button" className={link + " font-medium text-left " + tap} onClick={() => openFamily(h.id)}>{name}</button>
                        </span></TableCell>
                        <TableCell><StackLabel>Phone</StackLabel>{p.phone ? <a className={link} href={`tel:${p.phone}`}>{fmtPhone(p.phone)}</a> : none}</TableCell>
                        <TableCell><StackLabel>City</StackLabel>{h.city || none}</TableCell>
                        <TableCell><StackLabel>Age and grade</StackLabel>{ageAndGrade(r) || none}</TableCell>
                        <TableCell><StackLabel>Status</StackLabel>{statName(p.status)}</TableCell>
                        <TableCell><StackLabel>Sundays</StackLabel>{parishName(p.parish) || none}</TableCell>
                        {clergy && <TableCell><StackLabel>Tier</StackLabel>{live(p) && tiers &&
                            <select className={inputClass} disabled={busy} aria-label={`Engagement tier for ${name}`} value={tiers[k] ?? ""}
                                    onChange={e => save([r], e.target.value as Tier, "Saved")}>
                                <option value="">Not yet set</option>
                                {TIERS.map(t => <option key={t} value={t}>{t}</option>)}
                            </select>}</TableCell>}
                    </TableRow>;
                })}
            </TableBody>
        </Table></TableBox>}
        {rows.length > limit && <div className="flex justify-center">
            <Btn ghost onClick={() => setLimit(l => l + PAGE)}>Show {Math.min(PAGE, rows.length - limit)} more</Btn>
        </div>}
    </Page>;
}
