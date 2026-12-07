import React from "react";
import type { CMSView } from "@firecms/core";
import { canSeePastoral, type Role } from "../roles";
import { DASHBOARD_PATH, DashboardView, VISITS_PATH } from "./DashboardView";
import { MEMBER_ACTIVITY_PATH } from "./memberActivity";
import { MemberActivityView } from "./MemberActivityView";
import { VisitsView } from "./VisitsView";

/**
 * Dashboard, visits and member activity pages. Clergy and admins only: servants get none, and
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
        },
        {
            path: MEMBER_ACTIVITY_PATH,
            name: "Member activity",
            description: "Website sign-ins waiting for a decision, and recent links",
            icon: "how_to_reg",
            group: "Directory",
            view: <MemberActivityView/>
        }
    ];
}
