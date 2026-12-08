import React from "react";
import type { CMSView } from "@firecms/core";
import type { Role } from "../roles";
import { canSeePastoral } from "../roles";
import { DataView } from "./tools/DataView";
import { FamiliesConsoleView } from "./FamiliesConsoleView";
import { HealthView } from "./tools/HealthView";
import { IntakeView } from "./tools/IntakeView";
import { MapView } from "./tools/MapView";
import { SublistsView } from "./tools/SublistsView";

const GROUP = "Directory";

/**
 * Data Health, intake, map, sublists, phone list and import/export, by role.
 * Servants get Data Health, the map and the phone list; clergy and admins get
 * everything. Firestore rules enforce the same limits.
 */
export function toolViews(role: Role): CMSView[] {
    const clergy = canSeePastoral(role);
    const views: CMSView[] = [{
        path: "directory/families",
        name: "Directory console",
        description: "Master-detail family cards, quick edit, and visit logging",
        icon: "groups",
        group: GROUP,
        view: <FamiliesConsoleView clergy={clergy}/>
    }, {
        path: "directory/health",
        name: "Data Health",
        description: "Missing, duplicate and questionable information",
        icon: "health_and_safety",
        group: GROUP,
        view: <HealthView clergy={clergy}/>
    }, {
        path: "directory/map",
        name: "Map and nearby",
        description: "Families on a map, and who lives near whom",
        icon: "map",
        group: GROUP,
        view: <MapView clergy={clergy}/>
    }, {
        path: "directory/data",
        name: clergy ? "Phone list and export" : "Phone list",
        description: clergy ? "Printable phone list, CSV import, directory CSV and full backup" : "Printable phone list and CSV import",
        icon: "contact_phone",
        group: GROUP,
        view: <DataView clergy={clergy}/>
    }];
    if (clergy) views.push({
        path: "directory/intake",
        name: "Intake queue",
        description: "New families waiting for review",
        icon: "move_to_inbox",
        group: GROUP,
        view: <IntakeView/>
    }, {
        path: "directory/sublists",
        name: "Sublists",
        description: "Saved groups, members and printable rosters",
        icon: "checklist",
        group: GROUP,
        view: <SublistsView/>
    });
    return views;
}
