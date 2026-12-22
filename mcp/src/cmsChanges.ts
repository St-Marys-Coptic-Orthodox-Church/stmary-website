import { applicationDefault } from "firebase-admin/app";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import { APP_ICON, checkChange, iconProblem, needsReview, reviewNotes } from "./codeGuard.js";
import { COL } from "./config.js";

// CMS look changes: the AI proposes file contents, the server commits them to a branch and
// opens a PR, and Cloud Build builds the CMS and deploys it to a preview channel. Once an
// admin approves in chat, the PR is merged and Cloud Build deploys the CMS live.
//
// A change that touches the backend (codeGuard.ts needsReview) is never merged here: the
// developer merges it on GitHub, and only then does publish_cms_change deploy it. Nobody else
// has write access to the repo, so the merge is the approval.
//
// Builds run as the project's default compute service account, which must be able to deploy
// Hosting, the mcp function and Firestore rules.

export const REPO = "St-Marys-Coptic-Orthodox-Church/stmary-website";
const PROJECT = "stmary-website";
const SITE_ID = "admin-stmarychicago";
const BUILD_SA = "projects/stmary-website/serviceAccounts/705443336625-compute@developer.gserviceaccount.com";
const BRANCH_PREFIX = "cms-change/";
const GH = "https://api.github.com";
/** Images uploaded in the CMS (storage.rules: only admins can add them). */
const UPLOADS = "https://firebasestorage.googleapis.com/v0/b/stmary-website.firebasestorage.app/o/images%2F";

type ChangeDoc = {
    pr: number; branch: string; sha: string; title: string; requestedBy: string;
    previewBuild?: string; liveBuild?: string; mergedSha?: string;
};

async function gh<T>(token: string, path: string, init: RequestInit = {}): Promise<T> {
    const res = await fetch(`${GH}${path}`, {
        ...init,
        headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", ...(init.headers || {}) }
    });
    if (!res.ok) throw new Error(`GitHub ${init.method || "GET"} ${path.split("?")[0]} failed: HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
    return res.status === 204 ? (undefined as T) : res.json() as Promise<T>;
}

async function googleToken(): Promise<string> {
    return (await applicationDefault().getAccessToken()).access_token;
}

async function google<T>(url: string, init: RequestInit = {}): Promise<T> {
    const res = await fetch(url, { ...init, headers: { Authorization: `Bearer ${await googleToken()}`, "Content-Type": "application/json", ...(init.headers || {}) } });
    if (!res.ok) throw new Error(`${init.method || "GET"} ${url.split("?")[0]} failed: HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
    return res.json() as Promise<T>;
}

/** A file's text at a ref, or null if it doesn't exist there. */
export async function readFile(token: string, path: string, ref = "main"): Promise<string | null> {
    const res = await fetch(`${GH}/repos/${REPO}/contents/${encodeURIComponent(path).replace(/%2F/g, "/")}?ref=${encodeURIComponent(ref)}`, {
        headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github.raw+json" }
    });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`Reading ${path} failed: HTTP ${res.status}`);
    return res.text();
}

export async function listFiles(token: string, prefix: string, ref = "main"): Promise<string[]> {
    const tree = await gh<{ tree: { path: string; type: string }[] }>(token, `/repos/${REPO}/git/trees/${encodeURIComponent(ref)}?recursive=1`);
    return tree.tree.filter(t => t.type === "blob" && t.path.startsWith(prefix)).map(t => t.path);
}

type Target = { preview: number } | "cms" | "cms+backend";

/**
 * The Cloud Build script: check out exactly `sha`, build the CMS (which also type-checks),
 * then deploy it to a preview channel or live. Backend code is only ever deployed live, never
 * from a preview, which hasn't been reviewed. Exported for its test.
 */
export function buildScript(sha: string, target: Target): string {
    if (!/^[0-9a-f]{40}$/.test(sha)) throw new Error("Bad commit id");
    const backend = target === "cms+backend";
    const deploy = typeof target === "string"
        ? `npx -y firebase-tools@15 deploy --only ${backend ? "firestore:rules,functions:mcp," : ""}hosting:cms,hosting:cms-legacy --project ${PROJECT} --non-interactive`
        : `npx -y firebase-tools@15 hosting:channel:deploy pr-${Number(target.preview)} --only cms --expires 7d --project ${PROJECT} --non-interactive`;
    return [
        "set -euo pipefail",
        `git init -q src && cd src && git remote add origin https://github.com/${REPO}.git`,
        `git fetch -q --depth 1 origin ${sha} && git checkout -q FETCH_HEAD`,
        "cd cms && npm ci --no-audit --no-fund && npm run build && cd ..",
        ...(backend ? ["npm --prefix mcp ci --no-audit --no-fund"] : []),
        deploy
    ].join("\n");
}

async function startBuild(sha: string, target: Target): Promise<string> {
    const op = await google<{ metadata: { build: { id: string } } }>(`https://cloudbuild.googleapis.com/v1/projects/${PROJECT}/builds`, {
        method: "POST",
        body: JSON.stringify({
            steps: [{ name: "node:22", entrypoint: "bash", args: ["-c", buildScript(sha, target)] }],
            timeout: "1200s",
            serviceAccount: BUILD_SA,
            options: { logging: "CLOUD_LOGGING_ONLY" },
            tags: ["cms-change", typeof target === "string" ? "live" : `pr-${target.preview}`]
        })
    });
    return op.metadata.build.id;
}

type Build = { status: string; startTime?: string; finishTime?: string };

async function buildState(id: string | undefined): Promise<{ status: string; log?: string[] } | null> {
    if (!id) return null;
    const b = await google<Build>(`https://cloudbuild.googleapis.com/v1/projects/${PROJECT}/builds/${id}`);
    if (b.status !== "FAILURE" && b.status !== "TIMEOUT") return { status: b.status };
    // The end of the build log, so the AI can see why it failed and fix it.
    const logs = await google<{ entries?: { textPayload?: string }[] }>("https://logging.googleapis.com/v2/entries:list", {
        method: "POST",
        body: JSON.stringify({
            resourceNames: [`projects/${PROJECT}`],
            filter: `resource.type="build" AND resource.labels.build_id="${id}"`,
            orderBy: "timestamp desc",
            pageSize: 40
        })
    }).catch(() => ({ entries: [] as { textPayload?: string }[] }));
    return { status: b.status, log: (logs.entries || []).map(e => e.textPayload || "").reverse() };
}

async function previewUrl(pr: number): Promise<string | null> {
    const ch = await google<{ url?: string }>(`https://firebasehosting.googleapis.com/v1beta1/sites/${SITE_ID}/channels/pr-${pr}`).catch(() => null);
    return ch?.url ?? null;
}

type CheckRun = { id: number; name: string; status: string; conclusion: string | null };

/** The PR's checks, with the errors GitHub noted on failed ones. */
async function checkResults(token: string, sha: string) {
    const { check_runs } = await gh<{ check_runs: CheckRun[] }>(token, `/repos/${REPO}/commits/${sha}/check-runs?per_page=100`);
    const checks = await Promise.all(check_runs.map(async c => {
        const result = c.conclusion ?? c.status;
        if (result !== "failure" && result !== "timed_out") return { name: c.name, result };
        const notes = await gh<{ path: string; start_line: number; message: string }[]>(token, `/repos/${REPO}/check-runs/${c.id}/annotations?per_page=20`);
        return { name: c.name, result, errors: notes.map(n => `${n.path}:${n.start_line} ${n.message.slice(0, 500)}`) };
    }));
    return { checks };
}

type ChangedFile = { filename: string; patch?: string };

/** The files a commit changes compared with main. GitHub lists 300 at most, so a longer list can't be trusted. */
async function changedFiles(token: string, sha: string): Promise<ChangedFile[]> {
    const { files } = await gh<{ files: ChangedFile[] }>(token, `/repos/${REPO}/compare/main...${sha}`);
    if (files.length >= 300) throw new Error("This change touches too many files for the connector.");
    return files;
}

/** Those changes as text, for the AI to review. */
function diffText(files: ChangedFile[]): string {
    const diff = files.map(f => `--- ${f.filename}\n${f.patch ?? "(too large to show: compare it with read_cms_file)"}`).join("\n\n");
    return diff.length > 60_000 ? `${diff.slice(0, 60_000)}\n(cut short: compare the rest with read_cms_file)` : diff;
}

/** The review checklist, posted on the PR each time a change that needs review is proposed or revised. */
const reviewComment = (sha: string, files: ChangedFile[]) => [
    `**Needs the developer's review** (commit ${sha.slice(0, 7)})`,
    "This changes the backend, so the connector can't merge it. Nothing is live yet.",
    "Backend files:\n" + files.filter(f => needsReview([f.filename])).map(f => `- \`${f.filename}\``).join("\n"),
    "Look at:\n" + reviewNotes(files).map(n => `- [ ] ${n}`).join("\n"),
    "These notes come from simple text matching, so they can miss things: read the whole diff. To approve, wait for the checks and merge this PR. It goes live when an admin then publishes it from chat. To refuse, close it."
].join("\n\n");

/** An image uploaded in the CMS, as an app icon. */
async function readIcon(url: string): Promise<Buffer> {
    // Normalized first, so "../" can't lead to another bucket.
    if (!new URL(url).href.startsWith(UPLOADS)) throw new Error("The app icon must be an image uploaded in the CMS: give its firebasestorage.googleapis.com link.");
    const res = await fetch(url, { redirect: "error" });
    if (!res.ok) throw new Error(`Reading the app icon failed: HTTP ${res.status}`);
    const png = Buffer.from(await res.arrayBuffer());
    const problem = iconProblem(png);
    if (problem) throw new Error(problem);
    return png;
}

const changes = () => getFirestore().collection(COL.changes);

/** Commit files to a new branch (or an existing change's branch), open the PR, start the preview. */
export async function proposeChange(token: string, email: string, input: {
    title: string; summary: string; files: { path: string; content: string }[]; appIconUrl?: string; pr?: number;
}) {
    let branch: string, existing: ChangeDoc | undefined;
    if (input.pr) {
        existing = (await changes().doc(String(input.pr)).get()).data() as ChangeDoc | undefined;
        if (!existing) throw new Error(`PR #${input.pr} isn't a CMS change made with this tool.`);
        const pull = await gh<{ state: string }>(token, `/repos/${REPO}/pulls/${input.pr}`);
        if (pull.state !== "open") throw new Error(`PR #${input.pr} is ${pull.state}; propose a new change instead.`);
        branch = existing.branch;
    } else {
        const slug = input.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "change";
        branch = `${BRANCH_PREFIX}${slug}-${Date.now().toString(36)}`;
    }
    const base = input.pr ? branch : "main";
    const baseRef = await gh<{ object: { sha: string } }>(token, `/repos/${REPO}/git/ref/heads/${base}`);
    const baseSha = baseRef.object.sha;

    const withOld = await Promise.all(input.files.map(async f => ({ ...f, old: await readFile(token, f.path, baseSha) })));
    const problems = input.files.length || !input.appIconUrl ? checkChange(withOld) : [];
    if (problems.length) throw new Error(`Change refused:\n- ${problems.join("\n- ")}`);

    const entries: object[] = input.files.map(f => ({ path: f.path, mode: "100644", type: "blob", content: f.content }));
    if (input.appIconUrl) {
        const icon = await readIcon(input.appIconUrl);
        const blob = await gh<{ sha: string }>(token, `/repos/${REPO}/git/blobs`, {
            method: "POST", body: JSON.stringify({ content: icon.toString("base64"), encoding: "base64" })
        });
        entries.push({ path: APP_ICON, mode: "100644", type: "blob", sha: blob.sha });
    }

    const baseCommit = await gh<{ tree: { sha: string } }>(token, `/repos/${REPO}/git/commits/${baseSha}`);
    const tree = await gh<{ sha: string }>(token, `/repos/${REPO}/git/trees`, {
        method: "POST",
        body: JSON.stringify({ base_tree: baseCommit.tree.sha, tree: entries })
    });
    const commit = await gh<{ sha: string }>(token, `/repos/${REPO}/git/commits`, {
        method: "POST",
        body: JSON.stringify({ message: `${input.title}\n\n${input.summary}\n\nRequested by ${email} through the CMS connector.`, tree: tree.sha, parents: [baseSha] })
    });
    if (input.pr) {
        await gh(token, `/repos/${REPO}/git/refs/heads/${branch}`, { method: "PATCH", body: JSON.stringify({ sha: commit.sha }) });
    } else {
        await gh(token, `/repos/${REPO}/git/refs`, { method: "POST", body: JSON.stringify({ ref: `refs/heads/${branch}`, sha: commit.sha }) });
    }

    let pr = input.pr;
    if (!pr) {
        const pull = await gh<{ number: number }>(token, `/repos/${REPO}/pulls`, {
            method: "POST",
            body: JSON.stringify({
                title: input.title, head: branch, base: "main",
                body: `${input.summary}\n\nRequested by ${email} through the CMS connector. A preview is built automatically; it goes live only after an admin approves it in chat, and backend changes only after the developer merges this PR.`
            })
        });
        pr = pull.number;
    }
    const previewBuild = await startBuild(commit.sha, { preview: pr });
    await changes().doc(String(pr)).set({
        pr, branch, sha: commit.sha, title: existing?.title ?? input.title, requestedBy: email, previewBuild,
        updatedAt: FieldValue.serverTimestamp()
    }, { merge: true });
    // The PR exists by now, so a failure here mustn't look like a failed proposal and cause a second one.
    const files = await changedFiles(token, commit.sha).catch(() => null);
    const review = needsReview(files ? files.map(f => f.filename) : input.files.map(f => f.path));
    let commented = false;
    if (review && files) {
        commented = await gh(token, `/repos/${REPO}/issues/${pr}/comments`, { method: "POST", body: JSON.stringify({ body: reviewComment(commit.sha, files) }) })
            .then(() => true, () => false);
    }
    const url = `https://github.com/${REPO}/pull/${pr}`;
    return {
        pr, url, previewBuild,
        diff: files ? diffText(files) : "Not available: compare the files with read_cms_file, with and without pr.",
        needsDeveloperReview: review,
        ...(review && files ? { reviewNotes: reviewNotes(files), ...(commented ? {} : { warning: "The review notes couldn't be posted on the PR, so include them when you ask the developer." }) } : {}),
        note: "Review the diff now, as described in propose_cms_change. The preview is building; this takes about 3 minutes. Use check_cms_change to get the preview link and the checks."
            + (review ? ` ${ASK_DEVELOPER(url)} The preview shows only the CMS screens, still using today's backend.` : "")
    };
}

const ASK_DEVELOPER = (url: string) => `This changes the backend, so the church's developer must review and merge it on GitHub first. Once the checks pass, ask the admin to send the developer this link: ${url}. After it is merged, call publish_cms_change to put it live.`;

export async function changeStatus(token: string, pr: number) {
    const c = (await changes().doc(String(pr)).get()).data() as ChangeDoc | undefined;
    if (!c) throw new Error(`PR #${pr} isn't a CMS change made with this tool.`);
    const pull = await gh<{ state: string; merged: boolean; mergeable_state: string; head: { sha: string } }>(token, `/repos/${REPO}/pulls/${pr}`);
    // The checks are extra: if GitHub won't give them, the build status still comes back.
    const checks = await checkResults(token, pull.head.sha).catch(e => ({ checksUnavailable: (e as Error).message }));
    const preview = await buildState(c.previewBuild);
    const live = await buildState(c.liveBuild);
    // If GitHub won't list the files, assume review is needed: publish_cms_change checks again.
    const review = await changedFiles(token, pull.head.sha).then(f => needsReview(f.map(x => x.filename)), () => true);
    return {
        pr, title: c.title, url: `https://github.com/${REPO}/pull/${pr}`,
        state: pull.merged ? "merged" : pull.state,
        // GitHub's own answer, from main's ruleset. "unstable" is only an optional check not passing.
        ...(pull.state === "open" ? { requiredChecksPassed: ["clean", "unstable"].includes(pull.mergeable_state), mergeState: pull.mergeable_state } : {}),
        ...(pull.state === "open" ? { needsDeveloperReview: review } : {}),
        ...checks,
        preview: preview && { build: preview.status, ...(preview.status === "SUCCESS" ? { link: await previewUrl(pr), note: "Sign in with Chrome; Safari may refuse sign-in on preview links." } : {}), ...(preview.log ? { log: preview.log } : {}) },
        ...(live ? { live: { build: live.status, ...(live.log ? { log: live.log } : {}) } } : {})
    };
}

/**
 * Put a change live. A CMS-only change is merged here first; a backend change must already have
 * been merged by the developer on GitHub. Also restarts a deploy that failed.
 */
export async function publishChange(token: string, email: string, pr: number) {
    const c = (await changes().doc(String(pr)).get()).data() as ChangeDoc | undefined;
    if (!c) throw new Error(`PR #${pr} isn't a CMS change made with this tool.`);
    const url = `https://github.com/${REPO}/pull/${pr}`;
    const pull = await gh<{ state: string; merged: boolean; head: { sha: string } }>(token, `/repos/${REPO}/pulls/${pr}`);
    if (pull.merged) return deployMerged(token, email, pr, c);
    if (pull.state !== "open") throw new Error(`PR #${pr} is ${pull.state}.`);
    if (pull.head.sha !== c.sha) throw new Error(`PR #${pr} has commits that weren't made with this tool, so it can't be published this way.`);
    // From the commit that would be merged, never from what was recorded when it was proposed.
    if (needsReview((await changedFiles(token, c.sha)).map(f => f.filename))) throw new Error(`Not published. ${ASK_DEVELOPER(url)}`);
    const preview = await buildState(c.previewBuild);
    if (preview?.status !== "SUCCESS") throw new Error(`The preview for PR #${pr} hasn't built successfully (${preview?.status ?? "no build"}), so it can't go live.`);
    const merged = await gh<{ sha: string }>(token, `/repos/${REPO}/pulls/${pr}/merge`, {
        method: "PUT",
        body: JSON.stringify({ sha: c.sha, merge_method: "merge", commit_title: `Merge CMS change #${pr}: ${c.title}`, commit_message: `Approved by ${email} in chat.` })
    });
    const liveBuild = await startBuild(merged.sha, "cms");
    await changes().doc(String(pr)).update({ mergedSha: merged.sha, liveBuild, approvedBy: email, updatedAt: FieldValue.serverTimestamp() });
    return { pr, merged: merged.sha, liveBuild, note: "Merged. Deploying the CMS live; this takes about 3 minutes. Use check_cms_change to confirm. Admins need to refresh the CMS to see it." };
}

/** Deploy a change that is already on main, unless it's live or on its way. */
async function deployMerged(token: string, email: string, pr: number, c: ChangeDoc) {
    const live = await buildState(c.liveBuild);
    if (live && ["PENDING", "QUEUED", "WORKING", "SUCCESS"].includes(live.status)) throw new Error(`PR #${pr} is already merged, and its deploy is ${live.status}.`);
    const files = await gh<ChangedFile[]>(token, `/repos/${REPO}/pulls/${pr}/files?per_page=100`);
    // main as it is now, not this PR's merge: deploying an older commit would undo later changes.
    const main = await gh<{ object: { sha: string } }>(token, `/repos/${REPO}/git/ref/heads/main`);
    const liveBuild = await startBuild(main.object.sha, needsReview(files.map(f => f.filename)) ? "cms+backend" : "cms");
    await changes().doc(String(pr)).update({ mergedSha: main.object.sha, liveBuild, publishedBy: email, updatedAt: FieldValue.serverTimestamp() });
    return { pr, deploying: main.object.sha, liveBuild, note: "Already merged on GitHub. Deploying it live now; this takes about 5 minutes. Use check_cms_change to confirm, and tell the developer if it fails." };
}
