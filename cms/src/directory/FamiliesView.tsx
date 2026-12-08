import React, { useEffect, useMemo, useState } from "react";
import { useNavigationController, useSideEntityController } from "@firecms/core";
import type { Household, Person, Tier } from "./types";
import { COLLECTIONS, TIERS } from "./types";
import { addr, age, bdayMD, famName, fmtPhone, gradeLabel, gradeNum, PARISHES, relLabel, STATUSES, statName, headOf } from "./people";
import { cardPeople, emptyFilter, familyParishes, filterFamilies, type FamilyFilter } from "./familyList";
import { loadTiers, useLive } from "./tools/data";
import { Btn, Empty, inputClass, Page } from "./tools/ui";

// The Families page: a filter bar and one card per family, with the people in it.
// Click a card to open the family in the editor (the households collection's form).

const PAGE = 50;
const GRADES = Array.from({ length: 14 }, (_, i) => i - 1);

const chip = "inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium tracking-wide";
const chipOn = chip + " bg-primary/10 text-primary dark:bg-primary/20 dark:text-primary-light";
const chipOff = chip + " text-text-disabled dark:text-text-disabled-dark";

function initials(p: Person): string {
    return ((p.first?.[0] || "") + (p.last?.[0] || "")).toUpperCase() || "?";
}

function birthLine(p: Person): string {
    const b = bdayMD(p);
    if (!b) return p.ageGroup || "";
    const date = new Date(b.y ?? 2000, b.m, b.d).toLocaleDateString("en-US",
        b.y ? { month: "short", day: "numeric", year: "numeric" } : { month: "short", day: "numeric" });
    const a = age(p.dob);
    return a === null ? date : `${date} · ${a}`;
}

const stop = (e: React.SyntheticEvent) => e.stopPropagation();

function PersonTile({ p, kid }: { p: Person; kid: boolean }) {
    const grade = kid ? gradeLabel(gradeNum(p)) : "";
    const role = [relLabel(p), grade && (grade === "K" || grade === "Pre-K" ? grade : `${grade} grade`)].filter(Boolean).join(" · ");
    const moved = p.status === "moved";
    return <div className={"flex items-start gap-3 min-w-0" + (moved ? " opacity-60" : "")}>
        <span aria-hidden className={"shrink-0 w-9 h-9 rounded-full flex items-center justify-center text-xs font-semibold "
            + (kid ? "bg-surface-accent-200 text-text-secondary dark:bg-surface-accent-700 dark:text-text-secondary-dark"
                : "bg-primary/10 text-primary dark:bg-primary/20 dark:text-primary-light")}>
            {initials(p)}
        </span>
        <div className="min-w-0 text-[13px] leading-snug">
            <div className="font-medium text-text-primary dark:text-text-primary-dark truncate">
                {[p.first, p.last].filter(Boolean).join(" ") || "Unnamed"}
            </div>
            <div className="text-text-secondary dark:text-text-secondary-dark truncate">
                {role}{moved && " · Moved away"}
            </div>
            {birthLine(p) && <div className="text-text-secondary dark:text-text-secondary-dark">{birthLine(p)}</div>}
            {p.phone && <a href={`tel:${p.phone}`} onClick={stop} className="text-primary hover:underline">{fmtPhone(p.phone)}</a>}
        </div>
    </div>;
}

function FamilyCard({ h, onOpen }: { h: Household; onOpen: () => void }) {
    const { adults, kids } = cardPeople(h);
    const parishes = familyParishes(h);
    const address = h.unlisted ? "Address withheld" : addr(h);
    const grid = "grid gap-x-6 gap-y-4 grid-cols-[repeat(auto-fill,minmax(210px,1fr))]";
    return <article
        role="button"
        tabIndex={0}
        onClick={onOpen}
        onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onOpen(); } }}
        aria-label={`Open the ${famName(h)} family`}
        className="rounded-xl bg-surface-accent-50 dark:bg-surface-800 border border-black/[0.08] dark:border-white/[0.08] p-4 md:p-5 flex flex-col gap-4 cursor-pointer transition-colors hover:border-primary/40 focus-visible:outline-2 focus-visible:outline-primary">
        <header className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <h2 className="font-headers text-lg text-text-primary dark:text-text-primary-dark">{famName(h)} family</h2>
            <span className={chip + " border border-black/[0.1] dark:border-white/[0.12] text-text-secondary dark:text-text-secondary-dark"}>
                {statName(headOf(h).status)}
            </span>
            <span className={parishes.SMC ? chipOn : chipOff}>SMC</span>
            <span className={parishes.AMC ? chipOn : chipOff}>AMC</span>
            {h.archived && <span className={chip + " bg-surface-accent-200 dark:bg-surface-accent-700"}>Archived</span>}
            <span className="sm:ml-auto basis-full sm:basis-auto text-[13px]">
                {h.unlisted || address === "No address"
                    ? <span className="text-text-secondary dark:text-text-secondary-dark">{address}</span>
                    : <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`}
                         target="_blank" rel="noreferrer" onClick={stop}
                         className="text-text-secondary dark:text-text-secondary-dark hover:text-primary hover:underline">{address}</a>}
            </span>
        </header>
        {adults.length > 0 && <div className={grid}>{adults.map(p => <PersonTile key={p.id} p={p} kid={false}/>)}</div>}
        {adults.length > 0 && kids.length > 0 && <hr className="border-black/[0.08] dark:border-white/[0.08]"/>}
        {kids.length > 0 && <div className={grid}>{kids.map(p => <PersonTile key={p.id} p={p} kid/>)}</div>}
        {!adults.length && !kids.length && <p className="text-[13px] text-text-secondary dark:text-text-secondary-dark">No one listed</p>}
    </article>;
}

export function FamiliesView({ clergy }: { clergy: boolean }) {
    const { docs, loading, error } = useLive<Household>(COLLECTIONS.households);
    const navigation = useNavigationController();
    const sideEntity = useSideEntityController();
    const [f, setF] = useState<FamilyFilter>(emptyFilter);
    const [limit, setLimit] = useState(PAGE);
    const [tiers, setTiers] = useState<Record<string, Tier> | null>(null);
    const set = (patch: Partial<FamilyFilter>) => { setF(prev => ({ ...prev, ...patch })); setLimit(PAGE); };

    // Tiers cost one read per family, so they load only once someone filters by tier.
    useEffect(() => {
        if (!clergy || !f.tier || tiers || !docs.length) return;
        loadTiers(docs.map(h => h.id)).then(setTiers).catch(() => setTiers({}));
    }, [clergy, f.tier, tiers, docs]);

    const shown = useMemo(() => filterFamilies(docs, f, tiers ?? {}), [docs, f, tiers]);

    const collection = navigation.getCollection(COLLECTIONS.households);
    const open = (entityId?: string) => {
        if (collection) sideEntity.open({ path: COLLECTIONS.households, entityId, collection });
    };

    return <Page
        title="Families"
        sub={loading ? "Loading…" : `${shown.length} shown`}
        actions={<Btn onClick={() => open()}>Add family</Btn>}>
        <div className="flex flex-wrap items-center gap-2">
            <input type="search" value={f.q} onChange={e => set({ q: e.target.value })}
                   placeholder="Search name, address, phone, email" aria-label="Search families"
                   className={inputClass + " flex-1 min-w-[220px]"}/>
            <select className={inputClass} value={f.status} onChange={e => set({ status: e.target.value })} aria-label="Status">
                <option value="">Any status</option>
                {STATUSES.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
            </select>
            {clergy && <select className={inputClass} value={f.tier} onChange={e => set({ tier: e.target.value })} aria-label="Engagement tier">
                <option value="">Any tier</option>
                {TIERS.map(t => <option key={t} value={t}>{t}</option>)}
            </select>}
            <select className={inputClass} value={f.parish} onChange={e => set({ parish: e.target.value })} aria-label="Sunday church">
                <option value="">Any Sunday church</option>
                {PARISHES.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
                <option value="unset">Not set</option>
            </select>
            <select className={inputClass} value={f.grade} onChange={e => set({ grade: e.target.value })} aria-label="Grade">
                <option value="">Any grade</option>
                {GRADES.map(g => <option key={g} value={g}>{gradeLabel(g)}{g > 0 ? " grade" : ""}</option>)}
            </select>
            <label className="inline-flex items-center gap-2 text-sm text-text-secondary dark:text-text-secondary-dark px-1">
                <input type="checkbox" checked={f.showArchived} onChange={e => set({ showArchived: e.target.checked })}/>
                Show archived
            </label>
        </div>
        {f.tier && !tiers && <p className="text-sm text-text-secondary dark:text-text-secondary-dark">Loading engagement tiers…</p>}
        {error && <Empty>Couldn't load families: {error}</Empty>}
        {!loading && !error && !shown.length && <Empty>No families match.</Empty>}
        <div className="flex flex-col gap-3">
            {shown.slice(0, limit).map(h => <FamilyCard key={h.id} h={h} onOpen={() => open(h.id)}/>)}
        </div>
        {shown.length > limit && <div className="flex justify-center">
            <Btn ghost onClick={() => setLimit(l => l + PAGE)}>Show {Math.min(PAGE, shown.length - limit)} more</Btn>
        </div>}
    </Page>;
}
