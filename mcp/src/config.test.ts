import { expect, test } from "vitest";
import { isAllowedRedirect } from "./config.js";

test("only Claude's and Grok's connector callbacks are allowed", () => {
    expect(isAllowedRedirect("https://claude.ai/api/mcp/auth_callback")).toBe(true);
    expect(isAllowedRedirect("https://grok.com/connectors-oauth-exchange-code/")).toBe(true);
    expect(isAllowedRedirect("https://www.cursor.com/agents/mcp/oauth/callback")).toBe(true);
    expect(isAllowedRedirect("http://localhost:8787/callback")).toBe(true);
    expect(isAllowedRedirect("http://localhost:8787/other")).toBe(false);
    expect(isAllowedRedirect("https://evil.example/api/mcp/auth_callback")).toBe(false);
    expect(isAllowedRedirect("https://claude.ai.evil.example/api/mcp/auth_callback")).toBe(false);
    expect(isAllowedRedirect("http://claude.ai/api/mcp/auth_callback")).toBe(false);
    expect(isAllowedRedirect("https://claude.ai/api/mcp/auth_callback?x=1")).toBe(false);
});
