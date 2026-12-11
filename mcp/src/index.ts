import express from "express";
import { initializeApp } from "firebase-admin/app";
import { onRequest } from "firebase-functions/v2/https";
import { defineSecret } from "firebase-functions/params";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { mcpAuthRouter, getOAuthProtectedResourceMetadataUrl } from "@modelcontextprotocol/sdk/server/auth/router.js";
import { requireBearerAuth } from "@modelcontextprotocol/sdk/server/auth/middleware/bearerAuth.js";
import { MCP_URL, SITE } from "./config.js";
import { approve, describeRequest, provider } from "./oauth.js";
import { registerTools } from "./tools.js";
import { textsRouter } from "./texts.js";
import { directoryRouter } from "./directoryApi.js";

// The CMS's MCP server, for the Claude and Grok custom connectors. Firebase Hosting
// rewrites /mcp, the OAuth paths and /.well-known/* on the CMS site to this function, so
// everything is on https://admin-stmarychicago.web.app.

initializeApp();

/** A fine-grained GitHub token for this repo only (contents and pull requests), for CMS code changes. */
const githubToken = defineSecret("CMS_GITHUB_TOKEN");

const app = express();
// Behind Firebase Hosting and Cloud Run; needed for the SDK's per-IP rate limits.
app.set("trust proxy", true);

// Sender devices for the text queue (texts.ts), with their own keys rather than OAuth.
app.use("/texts", textsRouter);

// Other church apps reading the directory and suggesting corrections (directoryApi.ts), each with its own key.
app.use("/directory-api", directoryRouter);

app.use(mcpAuthRouter({
    provider,
    issuerUrl: new URL(SITE),
    resourceServerUrl: new URL(MCP_URL),
    resourceName: "St. Mary CMS",
    scopesSupported: []
}));

app.get("/oauth/request", describeRequest);
app.post("/oauth/approve", express.urlencoded({ extended: false }), approve);

const bearer = requireBearerAuth({
    verifier: provider,
    resourceMetadataUrl: getOAuthProtectedResourceMetadataUrl(new URL(MCP_URL))
});

// Stateless: a new server and transport per request, JSON responses (no streaming), since
// function instances don't share sessions and Hosting buffers responses.
app.post("/mcp", bearer, express.json(), async (req, res) => {
    const server = new McpServer({ name: "stmary-cms", version: "1.0.0" });
    registerTools(server, {
        email: String(req.auth?.extra?.email ?? ""),
        grantId: (req.auth?.extra?.grantId as string | null) ?? undefined,
        githubToken: githubToken.value() || undefined
    });
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on("close", () => {
        void transport.close();
        void server.close();
    });
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
});

app.all("/mcp", (_req, res) => {
    res.status(405).set("Allow", "POST").json({ error: "Use POST" });
});

export const mcp = onRequest({ region: "us-central1", memory: "512MiB", maxInstances: 5, secrets: [githubToken] }, app);
