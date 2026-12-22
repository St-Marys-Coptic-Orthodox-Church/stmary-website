import { afterEach, beforeEach, expect, test, vi } from "vitest";

const saved = vi.hoisted(() => new Map<string, Record<string, unknown>>());
vi.mock("firebase-admin/app", () => ({ applicationDefault: () => ({ getAccessToken: async () => ({ access_token: "t" }) }) }));
vi.mock("firebase-admin/firestore", () => ({
    FieldValue: { serverTimestamp: () => "now" },
    getFirestore: () => ({ collection: () => ({ doc: (id: string) => ({
        get: async () => ({ data: () => saved.get(id) }),
        set: async (v: object) => void saved.set(id, { ...saved.get(id), ...v }),
        update: async (v: object) => void saved.set(id, { ...saved.get(id), ...v })
    }) }) })
}));

const { buildScript, changeStatus, proposeChange, publishChange } = await import("./cmsChanges.js");

const sha = "a".repeat(40);

test("the preview build checks out the exact commit, builds, and deploys only to a preview channel", () => {
    const s = buildScript(sha, { preview: 61 });
    expect(s).toContain(`git fetch -q --depth 1 origin ${sha}`);
    expect(s).toContain("npm run build");
    expect(s).toContain("hosting:channel:deploy pr-61 --only cms --expires 7d");
    expect(s).not.toMatch(/deploy --only hosting:cms,/);
});

test("the live build deploys only the CMS sites", () => {
    const s = buildScript(sha, "cms");
    expect(s).toContain("deploy --only hosting:cms,hosting:cms-legacy");
    expect(s).not.toMatch(/functions|firestore|hosting:website/);
});

test("anything but a commit id is refused", () => {
    expect(() => buildScript("main; rm -rf /", "cms")).toThrow();
});

test("only a reviewed backend change deploys the function and rules, and never the website or indexes", () => {
    const s = buildScript(sha, "cms+backend");
    expect(s).toContain("deploy --only firestore:rules,functions:mcp,hosting:cms,hosting:cms-legacy");
    expect(s).not.toMatch(/indexes|storage|hosting:website/);
    expect(buildScript(sha, { preview: 5 })).not.toMatch(/functions|firestore/);
});

// ---- Proposing and publishing, against a pretend GitHub, Cloud Build and Storage ----

const main = "b".repeat(40);
let pull: { state: string; merged: boolean; mergeable_state: string; head: { sha: string } };
let files: { filename: string; patch?: string }[];
let builds: Record<string, string>;
let icon: Buffer;
let sent: { method: string; path: string; body: any }[];

beforeEach(() => {
    pull = { state: "open", merged: false, mergeable_state: "clean", head: { sha } };
    files = [{ filename: "cms/src/x.tsx", patch: "+a" }];
    builds = { preview: "SUCCESS" };
    icon = Buffer.alloc(0);
    sent = [];
    saved.clear();
    saved.set("7", { pr: 7, branch: "cms-change/x", sha, title: "X", previewBuild: "preview" });
    vi.stubGlobal("fetch", async (input: string, init: RequestInit = {}) => {
        const url = new URL(input), method = init.method || "GET", path = url.pathname;
        if (method !== "GET") sent.push({ method, path, body: JSON.parse(String(init.body)) });
        const json = (v: unknown) => new Response(JSON.stringify(v));
        if (url.host === "firebasestorage.googleapis.com") return new Response(new Uint8Array(icon));
        if (url.host === "firebasehosting.googleapis.com") return json({ url: "https://preview.example" });
        if (url.host === "cloudbuild.googleapis.com") return json(method === "POST" ? { metadata: { build: { id: "new" } } } : { status: builds[path.split("/").pop()!] });
        if (path.includes("/contents/")) return new Response("", { status: 404 });
        if (path.includes("/compare/")) return json({ files });
        if (path.endsWith("/check-runs")) return json({ check_runs: [] });
        if (path.endsWith("/pulls/7/files")) return json(files);
        if (path.endsWith("/merge")) return json({ sha: main });
        if (path.endsWith("/pulls/7")) return json(pull);
        if (path.endsWith("/pulls")) return json({ number: 7 });
        if (path.includes("/git/ref/")) return json({ object: { sha: main } });
        return json({ sha, tree: { sha } });
    });
});
afterEach(() => void vi.unstubAllGlobals());

const to = (end: string) => sent.filter(s => s.path.endsWith(end));
const deployed = () => to("/builds").map(b => b.body.steps[0].args[1] as string);
const BACKEND = { filename: "mcp/src/directoryApi.ts", patch: "+fetch(x)" };

test("a CMS-only change is merged and deployed from chat, without the backend", async () => {
    await publishChange("t", "a@example.com", 7);
    expect(to("/merge")).toHaveLength(1);
    expect(deployed()).toHaveLength(1);
    expect(deployed()[0]).not.toMatch(/functions|firestore/);
});

test.each([BACKEND, { filename: "firestore.rules" }, { filename: ".github/workflows/ci.yml" }, { filename: "app/page.tsx" }])(
    "a change with $filename can't be merged from chat, even mixed with CMS files", async f => {
        files.push(f);
        await expect(publishChange("t", "a@example.com", 7)).rejects.toThrow(/developer must review/);
        expect(sent).toEqual([]);
        expect((await changeStatus("t", 7)).needsDeveloperReview).toBe(true);
    });

test("a change too long for GitHub to list in full is refused", async () => {
    files = Array.from({ length: 300 }, (_, i) => ({ filename: `cms/src/${i}.ts` }));
    await expect(publishChange("t", "a@example.com", 7)).rejects.toThrow(/too many files/);
    expect(sent).toEqual([]);
});

test("once the developer merged a backend change, publishing deploys today's main, not the old commit", async () => {
    files.push(BACKEND);
    pull = { ...pull, state: "closed", merged: true };
    await publishChange("t", "a@example.com", 7);
    expect(to("/merge")).toHaveLength(0);
    expect(deployed()[0]).toContain("functions:mcp");
    expect(deployed()[0]).toContain(main);
    expect(saved.get("7")).toMatchObject({ liveBuild: "new", publishedBy: "a@example.com" });
});

test("a finished or running deploy isn't started again, a failed one can be", async () => {
    pull = { ...pull, state: "closed", merged: true };
    saved.set("7", { ...saved.get("7"), liveBuild: "live" });
    for (const status of ["SUCCESS", "WORKING", "QUEUED"]) {
        builds.live = status;
        await expect(publishChange("t", "a@example.com", 7)).rejects.toThrow(/already merged/);
    }
    builds.live = "FAILURE";
    await publishChange("t", "a@example.com", 7);
    expect(deployed()).toHaveLength(1);
});

test("a closed change that was never merged can't go live", async () => {
    pull = { ...pull, state: "closed" };
    await expect(publishChange("t", "a@example.com", 7)).rejects.toThrow(/closed/);
    expect(sent).toEqual([]);
});

test("a backend proposal gets a review checklist on its PR; a CMS one doesn't", async () => {
    const input = { title: "Change", summary: "Something", files: [{ path: "cms/src/x.tsx", content: "a" }] };
    expect((await proposeChange("t", "a@example.com", input)).needsDeveloperReview).toBe(false);
    expect(to("/comments")).toHaveLength(0);
    files = [BACKEND];
    const r = await proposeChange("t", "a@example.com", { ...input, files: [{ path: BACKEND.filename, content: "a" }] });
    expect(r.needsDeveloperReview).toBe(true);
    expect(to("/comments")[0].body.body).toMatch(/directoryApi.ts` talks to an outside address/);
    expect(deployed().join()).not.toMatch(/functions|firestore/);
});

test("the app icon comes only from the CMS's own uploads, and only as a square PNG", async () => {
    const input = { title: "New icon", summary: "The logo", files: [] };
    const mine = "https://firebasestorage.googleapis.com/v0/b/stmary-website.firebasestorage.app/o/images%2Fsite%2Flogo.png?alt=media";
    await expect(proposeChange("t", "a@example.com", { ...input, appIconUrl: "https://evil.example/a.png" })).rejects.toThrow(/uploaded in the CMS/);
    await expect(proposeChange("t", "a@example.com", { ...input, appIconUrl: mine.replace("site%2Flogo.png", "/../../../other/o/x.png") })).rejects.toThrow(/uploaded in the CMS/);
    icon = Buffer.from("<svg onload=alert(1)>".padEnd(60));
    await expect(proposeChange("t", "a@example.com", { ...input, appIconUrl: mine })).rejects.toThrow(/PNG/);
    expect(sent).toEqual([]);
    icon = Buffer.alloc(40);
    icon.write("\x89PNG\r\n\x1a\n\0\0\0\rIHDR", "latin1");
    icon.writeUInt32BE(512, 16);
    icon.writeUInt32BE(512, 20);
    await proposeChange("t", "a@example.com", { ...input, appIconUrl: mine });
    expect(to("/git/trees")[0].body.tree).toEqual([{ path: "cms/public/app-icon.png", mode: "100644", type: "blob", sha }]);
});

test("a proposal with no files and no icon is refused", async () => {
    await expect(proposeChange("t", "a@example.com", { title: "Nothing", summary: "Nothing", files: [] })).rejects.toThrow(/No files/);
});
