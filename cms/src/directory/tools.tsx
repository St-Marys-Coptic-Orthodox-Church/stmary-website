import React from "react";
import type { CMSView } from "@firecms/core";
import type { Role } from "../roles";
import { canSeePastoral } from "../roles";
import { AppAccessView } from "./tools/AppAccessView";
import { DataView } from "./tools/DataView";
import { FamiliesView } from "./FamiliesView";
import { HealthView } from "./tools/HealthView";
import { IntakeView } from "./tools/IntakeView";
import { OutsidersView } from "./tools/OutsidersView";
import { PeopleView } from "./PeopleView";
import { QuickDirectoryView } from "./tools/QuickDirectoryView";
import { MapView } from "./tools/MapView";
import { RequestsView } from "./tools/RequestsView";
import { SublistsView } from "./tools/SublistsView";
import { TextsView } from "./tools/TextsView";

const GROUP = "Directory";

/**
 * The directory's own pages, by role. Servants get families, people, Data Health,
 * the map and the phone list; clergy get everything but App access, which is for admins. Firestore rules enforce the same limits.
 */
export function toolViews(role: Role): CMSView[] {
    const clergy = canSeePastoral(role);
    const views: CMSView[] = [{
        path: "directory/quick",
        name: "Quick directory",
        description: "Look someone up fast: name, phone or city, then call, text or email",
        icon: "search",
        group: GROUP,
        view: <QuickDirectoryView/>
    }, {
        path: "directory/families",
        name: "Families",
        description: "Every family and the people in it, with filters",
        icon: "FamilyRestroom",
        group: GROUP,
        view: <FamiliesView clergy={clergy}/>
    }, {
        path: "directory/people",
        name: "People",
        description: clergy ? "Everyone in one list, with filters and engagement tiers" : "Everyone in one list, with filters",
        icon: "people",
        group: GROUP,
        view: <PeopleView clergy={clergy}/>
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
        path: "directory/requests",
        name: "Change requests",
        description: "Corrections suggested from other apps, waiting for review",
        icon: "rate_review",
        group: GROUP,
        view: <RequestsView/>
    }, {
        path: "directory/outsiders",
        name: "Not in the directory",
        description: "People visited or given communion who have no record yet",
        icon: "person_search",
        group: GROUP,
        view: <OutsidersView/>
    }, {
        path: "directory/sublists",
        name: "Sublists",
        description: "Saved groups, members and printable rosters",
        icon: "checklist",
        group: GROUP,
        view: <SublistsView/>
    }, {
        path: "directory/texts",
        name: "Texts",
        description: "Your scheduled texts, sent from your own number",
        icon: "sms",
        group: GROUP,
        view: <TextsView/>
    });
    if (role === "admin") views.push({
        path: "directory/app-access",
        name: "App access",
        description: "Keys that let other church apps read the directory and suggest corrections",
        icon: "key",
        group: GROUP,
        view: <AppAccessView/>
    });
    return views;
}
