// What a proposed CMS code change may touch. The code runs in admins' browsers with their
// access, so changes stay inside the CMS's own source, can't edit sign-in, roles, Firebase
// config or the connector sign-in page, and can't add new ways to send data anywhere.

const ALLOWED_PATH = /^cms\/src\/[A-Za-z0-9_\-/.]+\.(ts|tsx|css)$/;
const LOCKED = new Set([
    "cms/src/App.tsx", "cms/src/main.tsx", "cms/src/firebase_config.ts", "cms/src/emulators.ts",
    "cms/src/roles.ts", "cms/src/mcpLogin.ts", "cms/src/publish.ts", "cms/src/drafts.tsx"
]);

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
    [/<script\b|<iframe\b/gi, "script or iframe tags"]
];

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
        if (!ALLOWED_PATH.test(f.path) || f.path.includes("..")) {
            errors.push(`${f.path}: only .ts, .tsx and .css files under cms/src can be changed`);
            continue;
        }
        if (LOCKED.has(f.path)) {
            errors.push(`${f.path} handles sign-in, roles or publishing and can't be changed this way`);
            continue;
        }
        if (Buffer.byteLength(f.content) > MAX_BYTES) errors.push(`${f.path} is too large`);
        for (const [re, what] of RISKY) {
            if (count(re, f.content) > count(re, f.old ?? "")) errors.push(`${f.path} adds ${what}, which isn't allowed in CMS look changes`);
        }
    }
    return errors;
}
