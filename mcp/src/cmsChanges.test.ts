import { expect, test } from "vitest";
import { buildScript, openComments } from "./cmsChanges.js";

const sha = "a".repeat(40);

test("the preview build checks out the exact commit, builds, and deploys only to a preview channel", () => {
    const s = buildScript(sha, { preview: 61 });
    expect(s).toContain(`git fetch -q --depth 1 origin ${sha}`);
    expect(s).toContain("npm run build");
    expect(s).toContain("hosting:channel:deploy pr-61 --only cms --expires 7d");
    expect(s).not.toMatch(/deploy --only hosting:cms,/);
});

test("the live build deploys only the CMS sites", () => {
    const s = buildScript(sha, "live");
    expect(s).toContain("deploy --only hosting:cms,hosting:cms-legacy");
    expect(s).not.toMatch(/functions|firestore|hosting:website/);
});

test("anything but a commit id is refused", () => {
    expect(() => buildScript("main; rm -rf /", "live")).toThrow();
});

test("only CodeRabbit's comments on current code are passed on, without their markup", () => {
    const body = "<!-- hidden -->\n**<picture><img src=\"x\"></picture> Minor**\n\nHide the line.\n\n<details>\n<summary>Prompt</summary>\nDo this\n</details>";
    const c = { user: { login: "coderabbitai[bot]" }, path: "cms/src/a.tsx", line: 4, body };
    expect(openComments([c, { ...c, line: null }, { ...c, user: { login: "stranger" } }, { ...c, user: null }]))
        .toEqual([{ file: "cms/src/a.tsx", line: 4, comment: "** Minor**\n\nHide the line." }]);
});
