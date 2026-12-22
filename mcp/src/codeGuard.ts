// What a proposed code change may touch, in two groups (needsReview):
//
// - The CMS's own source, its app icon and its app name: an admin can publish these from chat.
//   The code runs in admins' browsers with their access, so it can't edit sign-in, roles,
//   Firebase config or the connector sign-in page, and can't add new ways to send data anywhere.
// - The backend (mcp/src, firestore.rules and the rules tests): this code reaches every family's
//   data past the rules, and no pattern check can prove it safe. The connector only opens the PR;
//   the developer reads it and merges it on GitHub. This file, the publishing code and the
//   connector's sign-in can't be changed through the connector at all.

const CMS_PATH = /^cms\/src\/[A-Za-z0-9_\-/.]+\.(ts|tsx|css)$/;
const BACKEND_PATH = /^(mcp\/src\/[A-Za-z0-9_\-/.]+\.ts|tests\/rules\/[A-Za-z0-9_\-.]+\.test\.mjs|firestore\.rules)$/;
const TEST_PATH = /\.test\.(ts|tsx|mjs)$/;
const MANIFEST = "cms/public/manifest.json";
/** Replaced only from an image uploaded in the CMS (cmsChanges.ts), never from text. */
export const APP_ICON = "cms/public/app-icon.png";
const LOCKED = new Set([
    "cms/src/App.tsx", "cms/src/main.tsx", "cms/src/firebase_config.ts", "cms/src/emulators.ts",
    "cms/src/roles.ts", "cms/src/mcpLogin.ts", "cms/src/publish.ts", "cms/src/drafts.tsx",
    "mcp/src/index.ts", "mcp/src/oauth.ts", "mcp/src/asUser.ts", "mcp/src/tools.ts",
    "mcp/src/config.ts", "mcp/src/config.test.ts", "mcp/src/codeGuard.ts", "mcp/src/codeGuard.test.ts",
    "mcp/src/cmsChanges.ts", "mcp/src/cmsChanges.test.ts"
]);

/** Whether the developer must merge this change on GitHub: anything but the CMS's own files. */
export const needsReview = (paths: string[]) => paths.some(p => !CMS_PATH.test(p) && p !== MANIFEST && p !== APP_ICON);

/** Patterns a change may not add more of (existing uses in a file are left alone). */
const RISKY: [RegExp, string][] = [
    [/\bfetch\s*\(/g, "network requests (fetch)"],
    [/XMLHttpRequest|sendBeacon|\bWebSocket\b|\bEventSource\b/g, "network requests"],
    [/https?:\/\//g, "outside web addresses"],
    // Protocol-relative addresses ("//evil.example") reach other sites as well.
    [/["'`(]\s*\/\/[^\s/"'`)]/g, "outside web addresses"],
    [/\bnew\s+Image\s*\(/g, "network requests (new Image)"],
    [/\beval\s*\(|new\s+Function\s*\(/g, "running code from text (eval)"],
    [/\bimport\s*\(/g, "loading code at runtime (import())"],
    [/dangerouslySetInnerHTML|\.innerHTML\s*=|\.outerHTML\s*=|insertAdjacentHTML/g, "raw HTML injection"],
    [/document\.cookie|localStorage|sessionStorage|indexedDB/g, "browser storage or cookies"],
    [/getIdToken|getAuthToken|refreshToken|accessToken/g, "sign-in tokens"],
    [/window\.open\s*\(|location\.(href|assign|replace)\b/g, "navigating away"],
    [/<script\b|<iframe\b/gi, "script or iframe tags"],
    // Tailwind runs these files while the CMS is being built, on the machine that deploys it.
    [/@(plugin|config)\b/g, "Tailwind plugins or config"]
];

/** The same for backend code, where nothing the church needs calls for these. Tests are exempt. */
const RISKY_BACKEND: [RegExp, string][] = [
    [/\beval\s*\(|new\s+Function\s*\(/g, "running code from text (eval)"],
    [/\bimport\s*\(|\brequire\s*\(|createRequire/g, "loading code at runtime"],
    [/["'`](node:)?(child_process|fs|fs\/promises|vm|module|worker_threads|net|tls|dgram)["'`]/g, "access to the server itself"],
    [/process\s*(\.|\[|\?)/g, "the server's settings and secrets (process)"],
    [/firebase-admin\/(auth|app)["'`]|firebase-functions\/params/g, "sign-in accounts or server credentials"],
    [/["'`/](admins|mcp[A-Z]\w*)\b/g, "the admin list or the connector's sign-in records"],
    [/\/(oauth|asUser|cmsChanges|codeGuard|tools|index)\.js["'`]/g, "the connector's sign-in or publishing code"],
    [/\.test\.js["'`]/g, "test files in live code"]
];

/** Allowed in a backend change, but pointed out to the developer. */
const NOTABLE: [RegExp, string][] = [
    [/\bfetch\s*\(|https?:\/\//g, "talks to an outside address"],
    [/\.delete\s*\(|recursiveDelete/g, "deletes data"],
    [/\.(set|update|add|create)\s*\(/g, "writes data"],
    [/collectionGroup\s*\(|\.listCollections\s*\(/g, "reads across the whole database"],
    [/\b(pastoral|visits|ownerUid|unlisted)\b/g, "mentions pastoral notes, visits, accounts or unlisted families"],
    [/\b(logger|console)\.\w+\s*\(/g, "writes to the logs (check no personal details go there)"],
    [/\ballow\b/g, "changes who may read or write"],
    [/:\s*if\s+true\b/g, "opens data to everyone"]
];

/** The parts of firestore.rules that decide who is who. They must stay word for word. */
const LOCKED_RULES = ["function isAuthenticated()", "function myEmail()", "function isListed()", "function myRole()",
    "function isAdmin()", "function isClergy()", "function isServant()", "match /admins/{email}", "match /{document=**}"];
/** Rules add up, and a nested function can hide an outer one, so no further mentions may appear either. */
const RULES_NAMES = /\bfunction\s+(isAuthenticated|myEmail|isListed|myRole|isAdmin|isClergy|isServant)\b|\/admins\b|\/mcp[A-Z]\w*|=\s*\*\*|\bmatch\s+\/\{|\bmatch\s+\/databases\b/g;

/** From `header` to the end of its { } block, or null if it isn't there. */
function block(text: string, header: string): string | null {
    const start = text.indexOf(header);
    if (start < 0) return null;
    let depth = 0;
    for (let i = start + header.length; i < text.length; i++) {
        if (text[i] === "{") depth++;
        if (text[i] === "}" && --depth === 0) return text.slice(start, i + 1);
    }
    return null;
}

const names = (text: string) => (text.match(RULES_NAMES) || []).map(m => m.replace(/\s+/g, " ")).sort().join("\n");

function rulesProblems(content: string, old: string): string[] {
    const changed = LOCKED_RULES.filter(h => block(content, h) !== block(old, h));
    if (changed.length) return [`firestore.rules: ${changed.join(", ")} can't be changed this way`];
    if (names(content) !== names(old)) return ["firestore.rules: can't add or remove rules about roles, the admin list, the connector's records or whole-database matches"];
    return [];
}

/** Only the app's name and colors may change in the manifest. */
function manifestProblems(content: string, old: string | null): string[] {
    try {
        const now = JSON.parse(content), was = JSON.parse(old ?? "{}");
        for (const k of ["name", "short_name"]) {
            if (typeof now[k] !== "string" || !now[k].trim() || now[k].length > 60) return [`${MANIFEST}: ${k} must be 1 to 60 characters`];
        }
        for (const k of ["theme_color", "background_color"]) {
            if (!/^#[0-9a-f]{6}$/i.test(now[k])) return [`${MANIFEST}: ${k} must be a color like #8a1c1c`];
        }
        const rest = ({ name, short_name, theme_color, background_color, ...r }: Record<string, unknown>) => JSON.stringify(r);
        return rest(now) === rest(was) ? [] : [`${MANIFEST}: only name, short_name, theme_color and background_color can be changed`];
    } catch {
        return [`${MANIFEST} isn't valid JSON`];
    }
}

/** What's wrong with an app icon, or null. Checks the PNG header: a square of 180 to 1024 pixels. */
export function iconProblem(png: Buffer): string | null {
    if (png.length > 1_000_000) return "The app icon must be under 1 MB";
    if (png.length < 33 || png.toString("latin1", 0, 8) !== "\x89PNG\r\n\x1a\n" || png.toString("latin1", 12, 16) !== "IHDR") return "The app icon must be a PNG image";
    const [w, h] = [png.readUInt32BE(16), png.readUInt32BE(20)];
    return w === h && w >= 180 && w <= 1024 ? null : `The app icon must be square, 180 to 1024 pixels (this one is ${w}x${h})`;
}

const MAX_FILES = 20;
const MAX_BYTES = 200_000;

const count = (re: RegExp, s: string) => (s.match(re) || []).length;

/** Problems with a set of file changes; empty when it may go ahead. */
export function checkChange(files: { path: string; content: string; old: string | null }[]): string[] {
    const errors: string[] = [];
    if (!files.length) errors.push("No files given");
    if (files.length > MAX_FILES) errors.push(`At most ${MAX_FILES} files per change`);
    const seen = new Set<string>();
    for (const f of files) {
        if (seen.has(f.path)) errors.push(`${f.path} is listed twice`);
        seen.add(f.path);
        const backend = BACKEND_PATH.test(f.path);
        if ((!CMS_PATH.test(f.path) && !backend && f.path !== MANIFEST) || f.path.includes("..")) {
            errors.push(`${f.path}: only .ts, .tsx and .css files under cms/src, ${MANIFEST}, .ts files under mcp/src, firestore.rules and tests/rules/*.test.mjs can be changed`);
            continue;
        }
        if (LOCKED.has(f.path)) {
            errors.push(`${f.path} handles sign-in, roles, publishing or these checks and can't be changed this way`);
            continue;
        }
        if (Buffer.byteLength(f.content) > MAX_BYTES) errors.push(`${f.path} is too large`);
        if (f.path === MANIFEST) errors.push(...manifestProblems(f.content, f.old));
        if (f.path === "firestore.rules") errors.push(...rulesProblems(f.content, f.old ?? ""));
        const risky = !backend ? RISKY : TEST_PATH.test(f.path) || f.path === "firestore.rules" ? [] : RISKY_BACKEND;
        for (const [re, what] of risky) {
            if (count(re, f.content) > count(re, f.old ?? "")) errors.push(`${f.path} adds ${what}, which isn't allowed through the connector`);
        }
    }
    return errors;
}

/** What the developer should look at in a change that needs review, from GitHub's list of changed files. */
export function reviewNotes(files: { filename: string; patch?: string }[]): string[] {
    const notes: string[] = [];
    for (const f of files.filter(x => needsReview([x.filename]) && !TEST_PATH.test(x.filename))) {
        if (f.patch === undefined) notes.push(`\`${f.filename}\`: too large to check here, read the whole file`);
        const lines = (f.patch ?? "").split("\n").filter(l => /^[+-]/.test(l)).join("\n");
        for (const [re, what] of NOTABLE) if (count(re, lines)) notes.push(`\`${f.filename}\` ${what}`);
    }
    const tests = files.filter(f => TEST_PATH.test(f.filename));
    if (!tests.length) notes.push("No tests were added or changed");
    for (const f of tests) if (/^-/m.test(f.patch ?? "-")) notes.push(`\`${f.filename}\` changes or removes existing test lines: check it doesn't weaken a test to make it pass`);
    return notes;
}
