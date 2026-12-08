/** The directory dashboard: totals, monthly visits, engagement, call list, follow-ups, visits, birthdays. */
import React, { useMemo } from "react";
import { Link } from "react-router-dom";
import { Button } from "@firecms/ui";
import { TIERS, type Day, type Tier } from "./types";
import {
    callList,
    familyCount,
    type Family,
    fullName,
    isOverdue,
    lastVisit,
    livingPeople,
    notReviewed,
    openFollowUps,
    tierCounts,
    unvisited,
    upcomingBirthdays
} from "./metrics";
import { famName, isoDay } from "./people";
import { usePastoralData } from "./pastoralData";
import {
    Empty,
    FamilyLink,
    formatDay,
    formatMonthDay,
    LoadState,
    Overdue,
    Page,
    Panel,
    PRIVACY_NOTE,
    Row,
    RowList,
    TIER_BAR_CLASSES,
    TierChip,
    useViewUrl
} from "./pastoralUi";
import { tap } from "./tools/ui";

export const DASHBOARD_PATH = "directory-dashboard";
export const VISITS_PATH = "directory-visits";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function recentVisitMonths(families: Family[], today: Day, count = 6) {
    const [y, m] = today.split("-").map(Number);
    const buckets: { key: string; label: string; value: number; current: boolean }[] = [];
    for (let i = count - 1; i >= 0; i--) {
        const d = new Date(Date.UTC(y, m - 1 - i, 1));
        const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
        buckets.push({ key, label: MONTHS[d.getUTCMonth()], value: 0, current: i === 0 });
    }
    const byKey = new Map(buckets.map(b => [b.key, b]));
    for (const f of families) {
        for (const v of f.visits) {
            const k = v.date?.slice(0, 7);
            const bucket = k ? byKey.get(k) : undefined;
            if (bucket) bucket.value++;
        }
    }
    return buckets;
}

function StatCard({ label, value, note, accent, to }: {
    label: string;
    value: number;
    note?: string;
    accent?: boolean;
    to?: string;
}) {
    const inner = (
        <div className="p-4 rounded-xl bg-surface-accent-50 dark:bg-surface-800 border border-black/[0.08] dark:border-white/[0.08] shadow-[0_1px_2px_rgba(31,27,22,0.04)] dark:shadow-none flex flex-col gap-2 transition-colors hover:border-black/[0.16] dark:hover:border-white/[0.16]">
            <span className="text-[13px] text-text-secondary dark:text-text-secondary-dark">{label}</span>
            <span className={`font-mono text-[28px] font-medium leading-none cms-tabular ${accent ? "text-primary dark:text-[#e08282]" : "text-text-primary dark:text-text-primary-dark"}`}>
                {value}
            </span>
            {note && <span className="text-xs text-text-disabled dark:text-text-disabled-dark">{note}</span>}
        </div>
    );
    return to ? <Link to={to} className="block">{inner}</Link> : inner;
}

function VisitsChart({ months }: { months: { key: string; label: string; value: number; current: boolean }[] }) {
    const maxV = Math.max(5, Math.ceil(Math.max(...months.map(m => m.value), 1) / 5) * 5);
    const ticks = [0, Math.round(maxV * 0.25), Math.round(maxV * 0.5), Math.round(maxV * 0.75), maxV];
    return (
        <svg viewBox="0 0 560 220" className="w-full h-auto block" role="img" aria-label="Monthly pastoral visits chart">
            {ticks.map(val => {
                const y = 188 - (val / maxV) * 164;
                return (
                    <g key={val}>
                        <line x1="36" y1={y} x2="548" y2={y} stroke="currentColor" strokeOpacity="0.08" strokeWidth="1"/>
                        <text x="26" y={y + 4} textAnchor="end" className="fill-text-disabled dark:fill-text-disabled-dark font-mono text-[11px]">{val}</text>
                    </g>
                );
            })}
            {months.map((d, idx) => {
                const x = 64 + idx * 80;
                const h = Math.max(d.value > 0 ? 4 : 0, (d.value / maxV) * 164);
                const y = 188 - h;
                return (
                    <g key={d.key}>
                        <rect
                            x={x}
                            y={y}
                            width="44"
                            height={h}
                            rx="4"
                            className={d.current
                                ? "fill-primary"
                                : "fill-surface-100 dark:fill-surface-accent-800 stroke-black/[0.12] dark:stroke-white/[0.14]"}
                        />
                        <text
                            x={x + 22}
                            y={y - 8}
                            textAnchor="middle"
                            className={`font-mono text-[12px] font-medium ${d.current ? "fill-primary dark:fill-[#e08282]" : "fill-text-secondary dark:fill-text-secondary-dark"}`}
                        >
                            {d.value}
                        </text>
                        <text x={x + 22} y="208" textAnchor="middle" className="fill-text-disabled dark:fill-text-disabled-dark font-mono text-[11px]">
                            {d.label}
                        </text>
                    </g>
                );
            })}
        </svg>
    );
}

function TierBars({ counts }: { counts: Record<Tier, number> }) {
    const tiers: Tier[] = [...TIERS, ""];
    const max = Math.max(1, ...tiers.map(t => counts[t]));
    return <div className="flex flex-col gap-2.5">
        {tiers.map(t => <div key={t || "unset"} className="grid grid-cols-[8rem_1fr_3rem] items-center gap-3 text-sm">
            <span className="text-text-secondary dark:text-text-secondary-dark">{t || "Not yet set"}</span>
            <div className="h-2.5 rounded bg-surface-100 dark:bg-surface-accent-800 overflow-hidden">
                <div className={`h-full rounded ${TIER_BAR_CLASSES[t]}`} style={{ width: `${counts[t] / max * 100}%` }}/>
            </div>
            <span className="text-right font-mono text-xs font-medium cms-tabular">{counts[t]}</span>
        </div>)}
    </div>;
}

export function DashboardView() {
    const { families, loading, error, reload } = usePastoralData();
    const today = isoDay();
    const visitsUrl = useViewUrl(VISITS_PATH);

    const data = useMemo(() => {
        if (!families) return null;
        const people = livingPeople(families);
        const months = recentVisitMonths(families, today, 6);
        const totalSixMonths = months.reduce((s, m) => s + m.value, 0);
        return {
            congregants: people.length,
            families: familyCount(families),
            tiers: tierCounts(people),
            notReviewed: notReviewed(people, today).length,
            callList: callList(people, today),
            followUps: openFollowUps(families),
            unvisited: unvisited(families, today),
            birthdays: upcomingBirthdays(families, today).slice(0, 12),
            months,
            totalSixMonths,
        };
    }, [families, today]);

    return <Page title="Dashboard"
                 subtitle={`Totals count living members only. ${PRIVACY_NOTE}`}
                 action={<Button variant="outlined" className={tap} onClick={reload} disabled={loading}>Refresh</Button>}>
        <LoadState loading={loading && !data} error={error} onRetry={reload}/>
        {data && <>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <StatCard label="Congregants" value={data.congregants} note="Living members"/>
                <StatCard label="Families" value={data.families} note="Active households"/>
                <StatCard label="Open follow-ups" value={data.followUps.length} note="Scheduled or overdue" accent={data.followUps.length > 0} to={visitsUrl}/>
                <StatCard label="Unvisited 12 months" value={data.unvisited.length} note="Pastoral call list" to={`${visitsUrl}?tab=unvisited`}/>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
                <Panel
                    title="Pastoral visits by month"
                    subtitle="Logged home and hospital visits, last 6 months"
                    action={<span className="font-mono text-xs text-text-disabled dark:text-text-disabled-dark whitespace-nowrap shrink-0 cms-tabular">{data.totalSixMonths} total</span>}
                    className="lg:col-span-2"
                >
                    <VisitsChart months={data.months}/>
                </Panel>

                <Panel
                    title="Open follow-ups"
                    subtitle="Overdue and upcoming"
                    action={data.followUps.length > 0 ? <Link className="text-xs text-text-secondary dark:text-text-secondary-dark hover:underline whitespace-nowrap" to={visitsUrl}>See all</Link> : undefined}
                >
                    {data.followUps.length ? <RowList>
                        {data.followUps.slice(0, 6).map(({ household, visit }) => <Row key={`${household.id}/${visit.id}`}
                            left={<FamilyLink household={household}>{famName(household)} family</FamilyLink>}
                            right={<>{isOverdue(visit, today) && <Overdue/>}{formatDay(visit.followUpDate) || "No date"}</>}/>)}
                    </RowList> : <Empty>No open follow-ups.</Empty>}
                </Panel>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <Panel title="Engagement">
                    <TierBars counts={data.tiers}/>
                    <p className="text-xs text-text-disabled dark:text-text-disabled-dark">
                        {data.notReviewed} {data.notReviewed === 1 ? "person has" : "people have"} no tier or
                        haven't been reviewed in 6 months.
                    </p>
                </Panel>

                <Panel title="Birthdays in the next 30 days">
                    {data.birthdays.length ? <RowList>
                        {data.birthdays.map(b => <Row key={`${b.household.id}/${b.person.id}`}
                                                      left={<FamilyLink household={b.household}>{fullName(b.person)}</FamilyLink>}
                                                      right={formatMonthDay(b.date) + (b.turning !== null ? `, turns ${b.turning}` : "")}/>)}
                    </RowList> : <Empty>No birthdays soon.</Empty>}
                </Panel>

                <Panel title="Call list: recently moved to Drifting or Disconnected">
                    {data.callList.length ? <RowList>
                        {data.callList.map(r => <Row key={`${r.household.id}/${r.person.id}`}
                                                     left={<FamilyLink household={r.household}>{fullName(r.person)}</FamilyLink>}
                                                     right={<TierChip tier={r.level?.tier ?? ""}/>}/>)}
                    </RowList> : <Empty>Nobody moved to these tiers in the last 60 days.</Empty>}
                </Panel>

                <Panel
                    title="Not visited in 12 months"
                    action={<Link className="text-xs text-text-secondary dark:text-text-secondary-dark hover:underline whitespace-nowrap" to={`${visitsUrl}?tab=unvisited`}>See all {data.unvisited.length}</Link>}
                >
                    {data.unvisited.length > 0 ? <RowList>
                        {data.unvisited.slice(0, 6).map(f => <Row key={f.household.id}
                            left={<FamilyLink household={f.household}>{famName(f.household)} family</FamilyLink>}
                            right={lastVisit(f.visits) ? formatDay(lastVisit(f.visits)) : "Never logged"}/>)}
                    </RowList> : <Empty>Every family has been visited in the last 12 months.</Empty>}
                </Panel>
            </div>
        </>}
    </Page>;
}
