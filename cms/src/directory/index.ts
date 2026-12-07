import type { CMSView, EntityCollection } from "@firecms/core";
import type { Role } from "../roles";
import { familiesCollections } from "./families";
import { pastoralViews } from "./pastoral";
import { toolViews } from "./tools";

/**
 * The parish directory's part of the CMS, by role. Each area lives in its own
 * module so it can be built and reviewed separately:
 *
 * - families.ts: families, people and tasks (FireCMS collections)
 * - pastoral.tsx: dashboard and visits pages (clergy and admins)
 * - tools.tsx: Data Health, intake, map, sublists, phone list, import/export
 *
 * Every module gets the role and returns only what that role may use. The
 * Firestore rules enforce the same limits.
 */
export function directoryCollections(role: Role | null): EntityCollection[] {
    if (!role) return [];
    return familiesCollections(role);
}

export function directoryViews(role: Role | null): CMSView[] {
    if (!role) return [];
    return [...pastoralViews(role), ...toolViews(role)];
}
