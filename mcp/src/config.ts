// Where the server lives and who may connect to it.

/** The CMS site. Hosting rewrites the MCP and OAuth paths here to this function. */
export const SITE = "https://admin-stmarychicago.web.app";
export const MCP_URL = `${SITE}/mcp`;

/** The public website (App Hosting's own address, as the CMS uses for refreshes). */
export const WEBSITE_URL = "https://stmary-website--stmary-website.us-east4.hosted.app";

/** The project's web API key, as in cms/src/firebase_config.ts. Not a secret. */
export const WEB_API_KEY = "AIzaSyD5YjXdKk4x99hW36gP-lfE3may8xkvdyA";

/**
 * The only places a sign-in may send its code back to: Claude's and Grok's connector
 * callbacks (Grok Bot's goes through Cursor). A client asking for any other redirect is refused at registration, so an
 * attacker can't register their own callback and phish an admin's sign-in.
 */
export const ALLOWED_REDIRECTS = [
    "https://claude.ai/api/mcp/auth_callback",
    "https://claude.com/api/mcp/auth_callback",
    "https://grok.com/connectors-oauth-exchange-code/",
    "https://grok.com/connectors-oauth-exchange-code",
    "https://console.x.ai/connectors-oauth-exchange-code/",
    "https://console.x.ai/connectors-oauth-exchange-code",
    // Grok Bot signs in through Cursor's agent service (it registers as "Cursor").
    "https://www.cursor.com/agents/mcp/oauth/callback",
    // Grok Bot on its own computer. A loopback callback delivers the code to the machine
    // whose browser did the sign-in, so it only works when Grok Bot's browser signs in.
    "http://localhost:8787/callback",
    "http://127.0.0.1:8787/callback"
];

export const isAllowedRedirect = (uri: string) => ALLOWED_REDIRECTS.includes(uri);

/** Lifetimes, in seconds. */
export const TTL = { request: 10 * 60, code: 5 * 60, access: 60 * 60, refresh: 30 * 24 * 60 * 60 };

/** Firestore collections. Browsers can't read or write them (firestore.rules denies). */
export const COL = {
    clients: "mcpClients",
    requests: "mcpAuthRequests",
    codes: "mcpCodes",
    tokens: "mcpTokens",
    grants: "mcpGrants",
    changes: "mcpChanges",
    audit: "mcpAudit"
} as const;
