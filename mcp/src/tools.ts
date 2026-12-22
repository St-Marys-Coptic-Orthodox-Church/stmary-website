import { getFirestore } from "firebase-admin/firestore";
import * as logger from "firebase-functions/logger";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { audit, createAs, idTokenFor, refreshWebsite, updateAs } from "./asUser.js";
import { CONTENT, describe, prepare, SETTINGS, SITE_TEXT, THEME } from "./fields.js";
import { searchFamilies, familyDetail } from "./families.js";
import { changeStatus, listFiles, proposeChange, publishChange, readFile } from "./cmsChanges.js";

// The tools Claude and Grok can call. Reads use the server's own access (every request has
// already re-checked that the person is an admin). Writes go in as that admin (asUser.ts), so
// Firestore's rules apply exactly as in the CMS. There is no delete tool, by design.

export type Caller = { email: string; grantId?: string; githubToken?: string };

const NO_GITHUB = "CMS code changes aren't set up yet: the server has no GitHub access token.";

/** Website collections the CMS edits (cms/src/collections/content.ts). */
export const WEBSITE_COLLECTIONS = ["announcements", "events", "sermons", "articles", "pages", "staff", "gallery", "services"] as const;
type Collection = typeof WEBSITE_COLLECTIONS[number];

/** The date each collection's items must have (firestore.rules), to sort newest first in the query. */
const DATED: Partial<Record<Collection, string>> = { announcements: "date", events: "startDate", sermons: "date", articles: "date" };

const APPEARANCE = { theme: THEME, siteText: SITE_TEXT } as const;

const reply = (value: unknown) => ({ content: [{ type: "text" as const, text: typeof value === "string" ? value : JSON.stringify(value, null, 2) }] });
const failure = (e: unknown) => ({ content: [{ type: "text" as const, text: (e as Error).message || String(e) }], isError: true });

/** Firestore values as plain JSON: timestamps become ISO strings. */
export function plain(v: unknown): unknown {
    if (v && typeof v === "object") {
        if ("toDate" in v && typeof (v as { toDate: unknown }).toDate === "function") return (v as { toDate: () => Date }).toDate().toISOString();
        if (Array.isArray(v)) return v.map(plain);
        return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, plain(x)]));
    }
    return v;
}

async function read(collection: string, id: string): Promise<Record<string, unknown> | null> {
    const snap = await getFirestore().collection(collection).doc(id).get();
    return snap.exists ? { id, ...(plain(snap.data()) as Record<string, unknown>) } : null;
}

/**
 * Audit a write that is already live. A failed audit entry is logged, not thrown: reporting the
 * write as failed would make the AI retry it (a second announcement). Directory lookups use
 * audit() directly, so they fail closed when the entry can't be saved.
 */
const auditWrite = (entry: Parameters<typeof audit>[0]) =>
    audit(entry).catch(e => logger.error("Audit entry not saved", { email: entry.email, tool: entry.tool, collection: entry.collection, id: entry.id, error: String(e) }));

const fieldList = WEBSITE_COLLECTIONS.map(c => `${c}: ${describe(CONTENT[c])}`).join("\n");
const refreshed = (ok: boolean) => ok ? "The website shows it now." : "Saved. The website couldn't be refreshed right now, so it will show within a day.";

export function registerTools(server: McpServer, caller: Caller) {
    const { email } = caller;

    server.registerTool("whoami", {
        title: "Who am I",
        description: "The CMS admin this connection is signed in as, and whether it can make changes.",
        annotations: { readOnlyHint: true }
    }, async () => reply({
        email, role: "admin", site: "St. Mary Coptic Orthodox Church of Chicago",
        canEdit: !!caller.grantId,
        ...(caller.grantId ? {} : { note: "Reconnect the connector to enable editing." })
    }));

    // ---- Website content: read, create, edit (no delete) ----

    server.registerTool("list_content", {
        title: "List website content",
        description: "List items in one of the website's collections (newest first where they have a date), with their id and main fields. services is the weekly service schedule.",
        inputSchema: {
            collection: z.enum(WEBSITE_COLLECTIONS).describe("Which collection"),
            limit: z.number().int().min(1).max(100).default(20).describe("How many items")
        },
        annotations: { readOnlyHint: true }
    }, async ({ collection, limit }) => {
        const col = getFirestore().collection(collection);
        const dated = DATED[collection];
        // Sort in the query where every item has the date; the rest are small, sorted here.
        const snap = dated ? await col.orderBy(dated, "desc").limit(limit).get() : await col.limit(500).get();
        const items: Record<string, unknown>[] = snap.docs.map(d => ({ id: d.id, ...(plain(d.data()) as Record<string, unknown>) }));
        if (!dated) {
            const when = (x: Record<string, unknown>) => String(x.date ?? "");
            items.sort((a, b) => when(b).localeCompare(when(a)));
        }
        // Bodies can be long; the list shows the start only (get_content has all of it).
        const trimmed = items.slice(0, limit).map(x => typeof x.body === "string" && x.body.length > 300 ? { ...x, body: x.body.slice(0, 300) + "…" } : x);
        const count = (await col.count().get()).data().count;
        return reply({ collection, count, items: trimmed });
    });

    server.registerTool("get_content", {
        title: "Get one content item",
        description: "One item from a website collection, with every field in full.",
        inputSchema: { collection: z.enum(WEBSITE_COLLECTIONS), id: z.string().min(1).max(200) },
        annotations: { readOnlyHint: true }
    }, async ({ collection, id }) => {
        const item = await read(collection, id);
        return item ? reply(item) : failure(new Error(`No ${collection} item with id ${id}`));
    });

    server.registerTool("create_content", {
        title: "Create website content",
        description: `Add a new item to a website collection. It goes live on the website right away, so confirm the details with the admin first. Dates: YYYY-MM-DD; event times are Chicago time, YYYY-MM-DDTHH:MM. Body fields are Markdown. Images can't be added here (use the CMS). Fields per collection:\n${fieldList}`,
        inputSchema: {
            collection: z.enum(WEBSITE_COLLECTIONS),
            fields: z.record(z.unknown()).describe("Field name to value")
        },
        annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false }
    }, async ({ collection, fields }) => {
        try {
            const values = prepare(CONTENT[collection as Collection], fields, true);
            const token = await idTokenFor(caller.grantId);
            const id = await createAs(token, collection, values);
            const after = await read(collection, id);
            await auditWrite({ email, tool: "create_content", collection, id, after });
            return reply({ created: after, note: refreshed(await refreshWebsite(token, collection)) });
        } catch (e) {
            return failure(e);
        }
    });

    server.registerTool("update_content", {
        title: "Edit website content",
        description: `Change some fields of an existing item. Only the fields given change; null clears an optional field. Changes go live on the website right away, so confirm them with the admin first. Fields per collection:\n${fieldList}`,
        inputSchema: {
            collection: z.enum(WEBSITE_COLLECTIONS),
            id: z.string().min(1).max(200),
            fields: z.record(z.unknown()).describe("Field name to new value")
        },
        annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true }
    }, async ({ collection, id, fields }) => {
        try {
            const values = prepare(CONTENT[collection as Collection], fields, false);
            const before = await read(collection, id);
            if (!before) throw new Error(`No ${collection} item with id ${id}`);
            const token = await idTokenFor(caller.grantId);
            await updateAs(token, collection, id, values);
            const after = await read(collection, id);
            await auditWrite({ email, tool: "update_content", collection, id, before, after });
            return reply({ updated: after, note: refreshed(await refreshWebsite(token, collection)) });
        } catch (e) {
            return failure(e);
        }
    });

    // ---- Site Settings (contact details and links; live at once) ----

    server.registerTool("get_site_settings", {
        title: "Get site settings",
        description: "The website's contact details and links (address, phone, email, donation form, live streams, forms).",
        annotations: { readOnlyHint: true }
    }, async () => reply(await read("settings", "site") ?? {}));

    server.registerTool("update_site_settings", {
        title: "Edit site settings",
        description: `Change some of the website's contact details and links. Live at once, so confirm with the admin first. Fields: ${describe(SETTINGS)}`,
        inputSchema: { fields: z.record(z.unknown()) },
        annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true }
    }, async ({ fields }) => {
        try {
            const values = prepare(SETTINGS, fields, false);
            const before = await read("settings", "site");
            const token = await idTokenFor(caller.grantId);
            await updateAs(token, "settings", "site", values, false);
            const after = await read("settings", "site");
            await auditWrite({ email, tool: "update_site_settings", collection: "settings", id: "site", before, after });
            return reply({ updated: after, note: refreshed(await refreshWebsite(token, "settings")) });
        } catch (e) {
            return failure(e);
        }
    });

    // ---- Theme and Site Text: edit the draft, then publish ----

    const kind = z.enum(["theme", "siteText"]).describe("theme: colors, fonts and text size. siteText: homepage wording and page subtitles.");

    server.registerTool("get_appearance", {
        title: "Get theme or site text",
        description: "The draft (being edited) and live versions of the Theme or the Site Text. Blank fields use the website's defaults.",
        inputSchema: { kind },
        annotations: { readOnlyHint: true }
    }, async ({ kind }) => reply({ draft: await read(kind, "draft") ?? {}, live: await read(kind, "site") ?? {} }));

    server.registerTool("update_appearance_draft", {
        title: "Edit the theme or site text draft",
        description: `Change the draft of the Theme or the Site Text. Visitors don't see drafts; publish_appearance makes it live. Theme fields: ${describe(THEME)}. Site Text fields: ${describe(SITE_TEXT)}. Empty text means the website's default.`,
        inputSchema: { kind, fields: z.record(z.unknown()) },
        annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true }
    }, async ({ kind, fields }) => {
        try {
            const values = prepare(APPEARANCE[kind], fields, false);
            const before = await read(kind, "draft");
            const token = await idTokenFor(caller.grantId);
            await updateAs(token, kind, "draft", values, false);
            const after = await read(kind, "draft");
            await auditWrite({ email, tool: "update_appearance_draft", collection: kind, id: "draft", before, after });
            return reply({ draft: after, note: "Draft saved. Visitors still see the live version until it's published. The admin can preview it from the CMS (Preview on website)." });
        } catch (e) {
            return failure(e);
        }
    });

    server.registerTool("publish_appearance", {
        title: "Publish the theme or site text",
        description: "Make the current draft of the Theme or the Site Text the live version visitors see, like the CMS's Publish button. Only call this after the admin has said in this chat that they want it published; show them what will change first.",
        inputSchema: { kind },
        annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true }
    }, async ({ kind }) => {
        try {
            const draft = await read(kind, "draft");
            if (!draft) throw new Error(`There is no ${kind} draft to publish.`);
            const { id: _id, ...values } = draft;
            const before = await read(kind, "site");
            const token = await idTokenFor(caller.grantId);
            // The live document becomes exactly the draft, as the CMS's Publish does.
            await updateAs(token, kind, "site", values, false);
            // Fields only on the live doc (removed from the draft) are cleared too.
            const stale = Object.keys(before ?? {}).filter(k => k !== "id" && !(k in values));
            if (stale.length) await updateAs(token, kind, "site", Object.fromEntries(stale.map(k => [k, null])), true);
            const after = await read(kind, "site");
            await auditWrite({ email, tool: "publish_appearance", collection: kind, id: "site", before, after });
            return reply({ published: after, note: refreshed(await refreshWebsite(token, kind)) });
        } catch (e) {
            return failure(e);
        }
    });

    // ---- Parish directory (read only) ----

    server.registerTool("search_families", {
        title: "Search the parish directory",
        description: "Find families by name, email, phone or city, and/or by a member's membership status or Sunday church. Returns a page of matches plus a count of members by status among all matches. Private parish data: use it only for what the admin asked.",
        inputSchema: {
            query: z.string().max(100).optional().describe("Name, email, phone or city"),
            status: z.enum(["active", "second", "visitor", "moved", "reposed"]).optional().describe("active is 1st Church, second is 2nd Church"),
            parish: z.enum(["SMC", "AMC", "both"]).optional().describe("Sunday church"),
            includeArchived: z.boolean().default(false),
            limit: z.number().int().min(1).max(100).default(20),
            offset: z.number().int().min(0).default(0)
        },
        annotations: { readOnlyHint: true }
    }, async (args) => {
        await audit({ email, tool: "search_families", query: args });
        return reply(await searchFamilies(args));
    });

    server.registerTool("get_family", {
        title: "Get a family",
        description: "One family from the parish directory: address (withheld for unlisted families) and each member's relation, membership status and its history, Sunday church, birthday, grade, phone and email. Private parish data.",
        inputSchema: { id: z.string().min(1).max(200) },
        annotations: { readOnlyHint: true }
    }, async ({ id }) => {
        await audit({ email, tool: "get_family", query: { id } });
        const family = await familyDetail(id);
        return family ? reply(family) : failure(new Error(`No family with id ${id}`));
    });

    // ---- CMS look changes: code through a PR, a preview, then live after approval ----

    const github = () => {
        if (!caller.githubToken) throw new Error(NO_GITHUB);
        return caller.githubToken;
    };

    server.registerTool("list_cms_files", {
        title: "List CMS and backend source files",
        description: "Source files under a folder, from the live version (main). cms/src is the CMS (a React + Vite app built on FireCMS, styled with Tailwind): start there. mcp/src is the backend (the directory API for other apps, the text queue and this connector), and tests/rules has the tests for firestore.rules.",
        inputSchema: { folder: z.string().regex(/^(cms\/src|cms\/public|mcp\/src|tests\/rules)(\/[A-Za-z0-9_\-.\/]*)?$/).default("cms/src") },
        annotations: { readOnlyHint: true }
    }, async ({ folder }) => {
        try {
            return reply(await listFiles(github(), folder.replace(/\/?$/, "/")));
        } catch (e) {
            return failure(e);
        }
    });

    server.registerTool("read_cms_file", {
        title: "Read a CMS or backend source file",
        description: "The full text of one source file (under cms, mcp/src or tests/rules, or firestore.rules), from the live version (main), or from a proposed change's PR.",
        inputSchema: {
            path: z.string().regex(/^((cms|mcp\/src|tests\/rules)\/[A-Za-z0-9_\-.\/]+|firestore\.rules)$/),
            pr: z.number().int().positive().optional().describe("Read the file as changed in this PR")
        },
        annotations: { readOnlyHint: true }
    }, async ({ path, pr }) => {
        try {
            const ref = pr ? `refs/pull/${pr}/head` : "main";
            const text = await readFile(github(), path, ref);
            return text === null ? failure(new Error(`${path} doesn't exist`)) : reply(text);
        } catch (e) {
            return failure(e);
        }
    });

    server.registerTool("propose_cms_change", {
        title: "Propose a change to the CMS, its app icon or its backend",
        description: "Change the CMS's own code (cms/src: React components, FireCMS collection settings, Tailwind/CSS), its app icon and name (appIconUrl, cms/public/manifest.json), or the backend (mcp/src, firestore.rules, tests/rules). An admin can publish CMS, icon and name changes from chat. A backend change must first be reviewed and merged on GitHub by the church's developer (needsDeveloperReview in the result): keep it small, never mix it with unrelated CMS changes, add tests for it, return no more personal data than was asked for, and explain in the summary, in plain words, what data it reads or changes and who can reach it. Give each changed file's complete new content; read it first with read_cms_file. The server opens a GitHub PR and builds a preview (about 3 minutes), and GitHub runs its checks. The result includes the diff against main: review it yourself as if someone else wrote it. Look for lines dropped or changed by accident, bugs, empty and error states, phone and dark mode, accessibility, and anything the admin did not ask for. Fix what you find in one revision, then use check_cms_change until everything has finished. Before asking the admin to approve, tell them what your review found, including anything left unfixed. Nothing goes live until publish_cms_change. To revise a change after feedback, call this again with its pr number. Limits: sign-in, roles, Firebase config, publishing and this connector's own checks are locked, including mcp/src/index.ts and firebase.json, so put new backend addresses under /directory-api in mcp/src/directoryApi.ts. No new npm packages, eval or runtime imports anywhere. In cms/src also no new network requests, outside links, raw HTML, storage or tokens. In the manifest only the name and colors can change.",
        inputSchema: {
            title: z.string().min(5).max(100).describe("Short title, e.g. 'Make the families table rows shorter'"),
            summary: z.string().min(10).max(3000).describe("What changes and why, in plain words"),
            files: z.array(z.object({ path: z.string(), content: z.string() })).max(20).default([]),
            appIconUrl: z.string().url().optional().describe("New app and iPhone home-screen icon: the link of a square PNG, 180 to 1024 pixels, that an admin uploaded in the CMS. Phones keep the old icon until it is added to the home screen again"),
            pr: z.number().int().positive().optional().describe("Add to an existing proposed change instead of starting a new one")
        },
        annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false }
    }, async (args) => {
        try {
            const result = await proposeChange(github(), email, args);
            await auditWrite({ email, tool: "propose_cms_change", id: String(result.pr), after: { title: args.title, files: args.files.map(f => f.path), appIconUrl: args.appIconUrl } });
            return reply(result);
        } catch (e) {
            return failure(e);
        }
    });

    server.registerTool("check_cms_change", {
        title: "Check a proposed CMS change",
        description: "Status of a proposed CMS change: its preview build and link, each GitHub check, whether the required ones passed (requiredChecksPassed), and whether the developer must review it (needsDeveloperReview). Call it again until the preview and every check have finished. If the build or a check failed, the log or errors are included: fix it with propose_cms_change (same pr), then check again. Then give the admin the preview link and the check results.",
        inputSchema: { pr: z.number().int().positive() },
        annotations: { readOnlyHint: true }
    }, async ({ pr }) => {
        try {
            return reply(await changeStatus(github(), pr));
        } catch (e) {
            return failure(e);
        }
    });

    server.registerTool("publish_cms_change", {
        title: "Publish a CMS change",
        description: "Put a proposed change live for everyone. Only call this after the admin has looked at the preview link and said in this chat that it should go live. A CMS, icon or name change is merged and deployed: use check_cms_change first, as the preview must have built and requiredChecksPassed must be true, or GitHub refuses the merge. A backend change is refused until the developer has merged it on GitHub; after that, this deploys it. Also call this to retry a deploy that failed.",
        inputSchema: { pr: z.number().int().positive() },
        annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false }
    }, async ({ pr }) => {
        try {
            const result = await publishChange(github(), email, pr);
            await auditWrite({ email, tool: "publish_cms_change", id: String(pr), after: result });
            return reply(result);
        } catch (e) {
            return failure(e);
        }
    });
}
