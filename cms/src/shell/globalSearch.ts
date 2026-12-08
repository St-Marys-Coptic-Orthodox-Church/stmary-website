/**
 * Broad search indexing and matching across CMS sections, parish families &
 * individual members, and website collections.
 */
import { getApp } from "firebase/app";
import { collection, getDocs, getFirestore } from "firebase/firestore";
import type { EntityCollection, NavigationEntry } from "@firecms/core";
import { COLLECTIONS, type Household, type Person } from "../directory/types";
import { addr, famName, live } from "../directory/people";

export type SearchKind = "family" | "content" | "section";

export type SearchItem = {
    id: string;
    kind: SearchKind;
    title: string;
    subtitle: string;
    badge: string;
    /** Lowercased text used for multi-token matching. */
    haystack: string;
    /** Lowercased primary title/names boosted in ranking. */
    primary: string;
    /** For section navigation. */
    url?: string;
    /** For opening directly in FireCMS SideEntityController. */
    collectionPath?: string;
    entityId?: string;
    /** For household matches, individual living members to surface matched names. */
    members?: { display: string; text: string }[];
};

const CONTENT_COLLECTIONS: { path: string; badge: string; fields: string[]; titleField?: string }[] = [
    { path: "announcements", badge: "Announcement", fields: ["title", "body"] },
    { path: "events", badge: "Event", fields: ["title", "location", "recurringPattern", "body"] },
    { path: "sermons", badge: "Sermon", fields: ["title", "speaker", "body"] },
    { path: "articles", badge: "Article", fields: ["title", "author", "excerpt", "body"] },
    { path: "staff", badge: "Staff", titleField: "name", fields: ["name", "title", "email", "phone", "body"] },
    { path: "gallery", badge: "Gallery", fields: ["title", "description"] },
    { path: "pages", badge: "Page", fields: ["title", "description", "body"] },
];

function personLabel(p: Person): string {
    const base = [p.first, p.last].filter(Boolean).join(" ").trim();
    if (p.nickname && base) return `${base} (${p.nickname})`;
    return base || p.nickname || p.copticName || "Member";
}

function personSearchText(p: Person): string {
    return [p.first, p.last, p.nickname, p.copticName, p.phone, p.email, p.occupation, p.interests, p.relation]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
}

export function householdToSearchItem(h: Household): SearchItem {
    const name = `${famName(h)} family`;
    const living = (h.people || []).filter(live);
    const members = living.map(p => ({ display: personLabel(p), text: personSearchText(p) }));
    const address = addr(h) || (h.zip ? `ZIP ${h.zip}` : "");
    const memberNames = living.map(p => p.first).filter(Boolean).join(", ");
    const subtitle = [memberNames, address].filter(Boolean).join(" · ") || "Parish household";
    const primary = `${name} ${members.map(m => m.display).join(" ")}`.toLowerCase();
    const haystack = `${primary} ${address} ${members.map(m => m.text).join(" ")}`.toLowerCase();
    return {
        id: `family:${h.id}`,
        kind: "family",
        title: name,
        subtitle,
        badge: "Family",
        haystack,
        primary,
        collectionPath: COLLECTIONS.households,
        entityId: h.id,
        members,
    };
}

export function contentDocToSearchItem(
    path: string,
    badge: string,
    id: string,
    data: Record<string, unknown>,
    fields: string[],
    titleField = "title"
): SearchItem {
    const rawTitle = String(data[titleField] || data.title || data.name || id).trim();
    const parts = fields.map(f => (typeof data[f] === "string" ? data[f] as string : "")).filter(Boolean);
    const subParts = fields
        .filter(f => f !== titleField && f !== "body")
        .map(f => (typeof data[f] === "string" ? (data[f] as string).trim() : ""))
        .filter(Boolean);
    const bodySnippet = typeof data.body === "string" ? data.body.replace(/[#*_`>\[\]]/g, " ").replace(/\s+/g, " ").trim().slice(0, 90) : "";
    const subtitle = subParts.join(" · ") || bodySnippet || badge;
    const primary = rawTitle.toLowerCase();
    const haystack = `${primary} ${parts.join(" ")}`.toLowerCase();
    return {
        id: `content:${path}/${id}`,
        kind: "content",
        title: rawTitle,
        subtitle,
        badge,
        haystack,
        primary,
        collectionPath: path,
        entityId: id,
    };
}

export function navEntryToSearchItem(entry: NavigationEntry): SearchItem {
    const primary = entry.name.toLowerCase();
    const haystack = `${primary} ${entry.description || ""} ${entry.group || ""} ${entry.path}`.toLowerCase();
    return {
        id: `section:${entry.id}`,
        kind: "section",
        title: entry.name,
        subtitle: entry.description || entry.group || "Section",
        badge: entry.group || "Section",
        haystack,
        primary,
        url: entry.url,
    };
}

/**
 * Multi-token broad search with prefix/title boost and matched-member callout.
 */
export function filterSearchItems(
    items: SearchItem[],
    query: string,
    filter: "all" | SearchKind = "all",
    limit = 40
): SearchItem[] {
    const scoped = filter === "all" ? items : items.filter(i => i.kind === filter);
    const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (tokens.length === 0) {
        return scoped.slice(0, limit);
    }

    const scored: { item: SearchItem; score: number }[] = [];
    for (const item of scoped) {
        if (!tokens.every(t => item.haystack.includes(t))) continue;
        let score = 0;
        const full = tokens.join(" ");
        if (item.primary.startsWith(full)) score += 100;
        else if (item.primary.includes(full)) score += 60;
        for (const t of tokens) {
            if (item.primary.includes(t)) score += 20;
        }
        if (item.kind === "family") score += 8;
        if (item.kind === "section") score += 4;

        // If a specific member matched (e.g. nickname, phone, email), surface them in the subtitle
        let displayItem = item;
        if (item.kind === "family" && item.members?.length) {
            const matched = item.members.filter(m => tokens.some(t => m.text.includes(t)));
            if (matched.length > 0) {
                const who = matched.slice(0, 3).map(m => m.display).join(", ");
                displayItem = { ...item, subtitle: `Match: ${who} · ${item.subtitle}` };
            }
        }
        scored.push({ item: displayItem, score });
    }

    scored.sort((a, b) => b.score - a.score || a.item.title.localeCompare(b.item.title));
    return scored.slice(0, limit).map(s => s.item);
}

/**
 * Loads searchable records from Firestore for the collections the signed-in user can access.
 */
export async function loadBroadSearchRecords(accessibleCollections: EntityCollection[]): Promise<SearchItem[]> {
    const db = getFirestore(getApp());
    const allowed = new Set(accessibleCollections.map(c => c.path));
    const tasks: Promise<SearchItem[]>[] = [];

    if (allowed.has(COLLECTIONS.households)) {
        tasks.push(
            getDocs(collection(db, COLLECTIONS.households))
                .then(snap => snap.docs
                    .map(d => ({ ...(d.data() as Omit<Household, "id">), id: d.id }))
                    .filter(h => !h.archived)
                    .map(householdToSearchItem)
                )
                .catch(() => [])
        );
    }

    for (const cfg of CONTENT_COLLECTIONS) {
        if (!allowed.has(cfg.path)) continue;
        tasks.push(
            getDocs(collection(db, cfg.path))
                .then(snap => snap.docs.map(d =>
                    contentDocToSearchItem(cfg.path, cfg.badge, d.id, d.data() as Record<string, unknown>, cfg.fields, cfg.titleField)
                ))
                .catch(() => [])
        );
    }

    const groups = await Promise.all(tasks);
    return groups.flat();
}
