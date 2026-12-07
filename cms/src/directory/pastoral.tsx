import React from "react";
import type { CMSView } from "@firecms/core";
import { canSeePastoral, type Role } from "../roles";
import { DASHBOARD_PATH, DashboardView, VISITS_PATH } from "./DashboardView";
import { VisitsView } from "./VisitsView";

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
        },
        {
            path: VISITS_PATH,
            name: "Pastoral visits",
            description: "Log visits, follow-ups and families not visited in 12 months",
            icon: "volunteer_activism",
            group: "Directory",
            view: <VisitsView/>
        }
    ];
}
