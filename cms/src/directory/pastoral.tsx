import React from "react";
import type { CMSView } from "@firecms/core";
import { canSeePastoral, type Role } from "../roles";
import { DASHBOARD_PATH, DashboardView } from "./DashboardView";

/**
 * Dashboard and visits pages. Clergy and admins only: servants get none, and
 * the Firestore rules refuse them the visits and engagement levels anyway.
 */
export function pastoralViews(role: Role): CMSView[] {
    if (!canSeePastoral(role)) return [];
    return [
        {
            path: DASHBOARD_PATH,
            name: "Dashboard",
            description: "Engagement, call list, follow-ups, visits and birthdays",
            icon: "space_dashboard",
            group: "Directory",
            view: <DashboardView/>
        }
    ];
}
