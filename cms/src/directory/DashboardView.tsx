/** The directory dashboard: totals, engagement, call list, follow-ups, visits, birthdays. */
import React, { useMemo } from "react";
import { Link } from "react-router-dom";
import { Button, Typography } from "@firecms/ui";
import { TIERS, type Tier } from "./types";
import {
    callList,
    familyCount,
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

function Stat({ value, label }: { value: number; label: string }) {
    return <div className="flex flex-col">
        <span className="text-3xl font-semibold">{value}</span>
        <Typography variant="caption" color="secondary">{label}</Typography>
    </div>;
}

function TierBars({ counts }: { counts: Record<Tier, number> }) {
    const tiers: Tier[] = [...TIERS, ""];
    const max = Math.max(1, ...tiers.map(t => counts[t]));
    return <div className="flex flex-col gap-2">
        {tiers.map(t => <div key={t || "unset"} className="grid grid-cols-[8rem_1fr_3rem] items-center gap-3 text-sm">
            <span>{t || "Not yet set"}</span>
            <div className="h-3 rounded bg-surface-100 dark:bg-surface-800 overflow-hidden">
                <div className={`h-full rounded ${TIER_BAR_CLASSES[t]}`} style={{ width: `${counts[t] / max * 100}%` }}/>
            </div>
            <b className="text-right">{counts[t]}</b>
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
        return {
            congregants: people.length,
            families: familyCount(families),
            tiers: tierCounts(people),
            notReviewed: notReviewed(people, today).length,
            callList: callList(people, today),
            followUps: openFollowUps(families),
            unvisited: unvisited(families, today),
            birthdays: upcomingBirthdays(families, today).slice(0, 12)
        };
    }, [families, today]);

    return <Page title="Dashboard"
                 subtitle={`Totals count living members only. ${PRIVACY_NOTE}`}
                 action={<Button variant="outlined" className={tap} onClick={reload} disabled={loading}>Refresh</Button>}>
        <LoadState loading={loading && !data} error={error} onRetry={reload}/>
        {data && <>
            <div className="flex flex-wrap gap-10">
                <Stat value={data.congregants} label="Congregants"/>
                <Stat value={data.families} label="Families"/>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <Panel title="Engagement">
                    <TierBars counts={data.tiers}/>
                    <Typography variant="body2" color="secondary">
                        {data.notReviewed} {data.notReviewed === 1 ? "person has" : "people have"} no tier or
                        haven't been reviewed in 6 months.
                    </Typography>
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

                <Panel title="Open follow-ups">
                    {data.followUps.length ? <RowList>
                        {data.followUps.slice(0, 8).map(({ household, visit }) => <Row key={`${household.id}/${visit.id}`}
                            left={<FamilyLink household={household}>{famName(household)} family</FamilyLink>}
                            right={<>{isOverdue(visit, today) && <Overdue/>}{formatDay(visit.followUpDate) || "No date"}</>}/>)}
                    </RowList> : <Empty>No open follow-ups.</Empty>}
                    {data.followUps.length > 8 && <Link className="text-sm text-primary hover:underline" to={visitsUrl}>
                        See all {data.followUps.length}
                    </Link>}
                </Panel>

                <Panel title="Not visited in 12 months">
                    <Typography variant="body2" color="secondary">
                        {data.unvisited.length} {data.unvisited.length === 1 ? "family" : "families"}.{" "}
                        <Link className="text-primary hover:underline" to={`${visitsUrl}?tab=unvisited`}>See all</Link>
                    </Typography>
                    {data.unvisited.length > 0 && <RowList>
                        {data.unvisited.slice(0, 6).map(f => <Row key={f.household.id}
                            left={<FamilyLink household={f.household}>{famName(f.household)} family</FamilyLink>}
                            right={lastVisit(f.visits) ? formatDay(lastVisit(f.visits)) : "Never logged"}/>)}
                    </RowList>}
                </Panel>
            </div>
        </>}
    </Page>;
}
