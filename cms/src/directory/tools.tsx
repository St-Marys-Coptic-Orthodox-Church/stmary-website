import React from "react";
import type { CMSView } from "@firecms/core";
import type { Role } from "../roles";
import { canSeePastoral } from "../roles";
import { HealthView } from "./tools/HealthView";

const GROUP = "Directory";

/**
 * Data Health, intake, map, sublists, phone list and import/export, by role.
 * Servants get Data Health, the map and the phone list; clergy and admins get
 * everything. Firestore rules enforce the same limits.
 */
export function toolViews(role: Role): CMSView[] {
    const clergy = canSeePastoral(role);
    const views: CMSView[] = [{
        path: "directory/health",
        name: "Data Health",
        description: "Missing, duplicate and questionable information",
        icon: "health_and_safety",
        group: GROUP,
        view: <HealthView clergy={clergy}/>
    }];
    return views;
}
