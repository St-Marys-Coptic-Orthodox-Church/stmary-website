/** Small pieces shared by the dashboard and visits pages. */
import React from "react";
import { Link } from "react-router-dom";
import { CircularProgressCenter, useNavigationController } from "@firecms/core";
import { Alert, Button, Chip, cls, paperMixin, Typography } from "@firecms/ui";
import type { Day, Household, Tier } from "./types";
import { COLLECTIONS } from "./types";

export const PRIVACY_NOTE = "Visits and engagement levels are visible to clergy and admins only.";

/** "Dec 6, 2026". */
export function formatDay(day?: Day): string {
    if (!day) return "";
    const d = new Date(`${day}T12:00:00`);
    return isNaN(d.getTime()) ? day : d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

/** "Dec 6". */
export function formatMonthDay(day: Day): string {
    return new Date(`${day}T12:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

/** Opens the family in the CMS's families collection. */
export function FamilyLink({ household, children }: { household: Household; children: React.ReactNode }) {
    const navigation = useNavigationController();
    const url = navigation.buildUrlCollectionPath(`${COLLECTIONS.households}/${household.id}`);
    // On touch screens the link reaches past its text, so it's a full finger tall without spreading the rows out.
    return <Link className="text-primary hover:underline font-medium pointer-coarse:inline-block pointer-coarse:py-3 pointer-coarse:-my-2" to={url.startsWith("/") ? url : `/${url}`}>
        {children}
    </Link>;
}

/** The URL of one of the directory's own pages, e.g. the visits page. */
export function useViewUrl(path: string): string {
    const { homeUrl } = useNavigationController();
    return `${homeUrl.replace(/\/$/, "")}/${path}`;
}

export function Page({ title, subtitle, action, children }: {
    title: string;
    subtitle?: React.ReactNode;
    action?: React.ReactNode;
    children: React.ReactNode;
}) {
    return <div className="w-full h-full overflow-auto">
        <div className="max-w-6xl mx-auto p-4 md:p-8 flex flex-col gap-6">
            <div className="flex flex-wrap items-end justify-between gap-4">
                <div>
                    <Typography variant="h4">{title}</Typography>
                    {subtitle && <Typography variant="body2" color="secondary">{subtitle}</Typography>}
                </div>
                {action}
            </div>
            {children}
        </div>
    </div>;
}

export function Panel({ title, children, className }: { title: string; children: React.ReactNode; className?: string }) {
    return <section className={cls(paperMixin, "p-4 flex flex-col gap-3", className)}>
        <Typography variant="subtitle1">{title}</Typography>
        {children}
    </section>;
}

export function Empty({ children }: { children: React.ReactNode }) {
    return <Typography variant="body2" color="secondary">{children}</Typography>;
}

/** A list of rows: something on the left, a note on the right. */
export function RowList({ children }: { children: React.ReactNode }) {
    return <ul className="flex flex-col divide-y divide-surface-200/40 dark:divide-surface-700/40">{children}</ul>;
}

export function Row({ left, right }: { left: React.ReactNode; right?: React.ReactNode }) {
    return <li className="flex items-center justify-between gap-3 py-2 text-sm">
        <span>{left}</span>
        {right && <span className="text-surface-600 dark:text-surface-400 text-right">{right}</span>}
    </li>;
}

export function Overdue() {
    return <span className="text-red-600 dark:text-red-400 font-medium">Overdue </span>;
}

const TIER_COLORS: Record<Tier, "greenLighter" | "blueLighter" | "orangeLighter" | "redLighter" | "grayLighter"> = {
    "Highly engaged": "greenLighter",
    Steady: "blueLighter",
    Drifting: "orangeLighter",
    Disconnected: "redLighter",
    "": "grayLighter"
};

export const TIER_BAR_CLASSES: Record<Tier, string> = {
    "Highly engaged": "bg-green-500",
    Steady: "bg-blue-500",
    Drifting: "bg-orange-500",
    Disconnected: "bg-red-500",
    "": "bg-surface-400"
};

export function TierChip({ tier }: { tier: Tier }) {
    return <Chip size="small" colorScheme={TIER_COLORS[tier]}>{tier || "Not yet set"}</Chip>;
}

/** Loading spinner, or an error with a retry button. */
export function LoadState({ loading, error, onRetry }: { loading: boolean; error: string | null; onRetry: () => void }) {
    if (error) {
        return <Alert color="error" action={<Button size="small" variant="text" onClick={onRetry}>Try again</Button>}>
            Couldn't load the directory: {error}
        </Alert>;
    }
    return loading ? <CircularProgressCenter/> : null;
}
