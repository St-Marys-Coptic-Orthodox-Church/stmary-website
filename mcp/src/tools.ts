import { getFirestore } from "firebase-admin/firestore";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

// The tools Claude and Grok can call. Phase 1 is read-only, to prove sign-in works end to
// end; writing tools (content, theme, CMS styling) come next.

/** Website collections the CMS edits (cms/src/collections/content.ts). */
export const WEBSITE_COLLECTIONS = ["announcements", "events", "sermons", "articles", "pages", "staff", "gallery", "services"] as const;

const text = (value: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(value, null, 2) }] });

/** Firestore values as plain JSON: timestamps become ISO strings. */
function plain(v: unknown): unknown {
    if (v && typeof v === "object") {
        if ("toDate" in v && typeof (v as { toDate: unknown }).toDate === "function") return (v as { toDate: () => Date }).toDate().toISOString();
        if (Array.isArray(v)) return v.map(plain);
        return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, plain(x)]));
    }
    return v;
}

export function registerTools(server: McpServer, email: string) {
    server.registerTool("whoami", {
        title: "Who am I",
        description: "The CMS admin this connection is signed in as.",
        annotations: { readOnlyHint: true }
    }, async () => text({ email, role: "admin", site: "St. Mary Coptic Orthodox Church of Chicago" }));

    server.registerTool("list_content", {
        title: "List website content",
        description: "List items in one of the website's collections (newest first where they have a date), with their id and main fields.",
        inputSchema: {
            collection: z.enum(WEBSITE_COLLECTIONS).describe("Which collection"),
            limit: z.number().int().min(1).max(100).default(20).describe("How many items")
        },
        annotations: { readOnlyHint: true }
    }, async ({ collection, limit }) => {
        const snap = await getFirestore().collection(collection).limit(500).get();
        const items: Record<string, unknown>[] = snap.docs.map(d => ({ id: d.id, ...(plain(d.data()) as Record<string, unknown>) }));
        const when = (x: Record<string, unknown>) => String(x.date ?? x.startDate ?? "");
        items.sort((a, b) => when(b).localeCompare(when(a)));
        // Bodies can be long; the list shows the start only.
        const trimmed = items.slice(0, limit).map(x => typeof x.body === "string" && x.body.length > 300 ? { ...x, body: x.body.slice(0, 300) + "…" } : x);
        return text({ collection, count: snap.size, items: trimmed });
    });
}
