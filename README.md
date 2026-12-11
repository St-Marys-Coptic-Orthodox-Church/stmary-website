# St. Mary's Coptic Orthodox Church website

The public website, admin CMS, and MCP server for St. Mary's Coptic Orthodox Church in Palatine, Illinois.

- **Website:** https://stmarychicago.web.app
- **Admin (CMS):** https://admin-stmarychicago.web.app

## Architecture

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/architecture-dark.png">
  <img src="docs/architecture.png" alt="Architecture: Next.js website on Firebase App Hosting, FireCMS admin on Hosting, and the MCP Cloud Function for Claude/Grok and SMS sender devices, all backed by Firebase (Firestore, Storage, Auth) and GitHub.">
</picture>

Interactive diagram: [`docs/architecture.html`](docs/architecture.html) · CMS deep-dives: [`Saving & rules`](docs/cms-save.html) · [`Caching`](docs/cms-cache.html) · [`Draft & preview`](docs/cms-drafts.html)

- **Website (`app/`, `components/`, `lib/`):** Next.js on Firebase App Hosting behind `stmarychicago.web.app` (60 s CDN, 1-day ISR and data cache, YouTube sermon feed). CMS saves call `/api/revalidate` to refresh changed pages immediately, and draft theme/text previews use `/api/preview`. The **member portal** (`/sign-in`, `/family`, `/onboarding`) uses a server-verified `__session` cookie and `/api/member/*` routes (`firebase-admin`) so browsers never read the parish directory directly.
- **CMS (`cms/`):** FireCMS on `admin-stmarychicago.web.app` with Google sign-in and three Firestore roles in `admins/{email}` (`admin`, `clergy`, `servant`). Manages website content, draft/publish appearance, Cloud Storage uploads, the parish directory, member-link approvals, per-clergy **Texts** (scheduled queue, birthday drafts, and SHA-256 sender device keys), **App access** (admin-made keys for other church apps), and **Change requests** (corrections those apps suggest, applied only when clergy or an admin approves).
- **MCP server (`mcp/`):** 2nd-Gen Cloud Function (`mcp`) rewritten behind `admin-stmarychicago.web.app` (`/mcp`, `/oauth/**`, `/texts/**`, `/directory-api/**`). Exposes OAuth-authenticated MCP tools for Claude and Grok (website content edits as the signed-in admin, directory lookups, and CMS GitHub PRs, audited in `mcpAudit`) alongside the `/texts/*` device-key API for Mac mini and Android SMS sender devices, and the `/directory-api/*` app-key API (`mcp/src/directoryApi.ts`) for reading chosen directory fields and suggesting corrections.

## Development

```bash
npm install && npm run dev           # website at http://localhost:3000
cd cms && npm install && npm run dev # admin at http://localhost:5173
```

Both connect to the live `stmary-website` Firebase project. Member sign-in refuses to start outside App Hosting unless the Firebase emulators are set, so local dev cannot touch the live directory:

```bash
npx firebase emulators:start --only firestore,auth --project demo-stmary-rules
FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099 \
NEXT_PUBLIC_MEMBER_PROJECT_ID=demo-stmary-rules NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099 \
npm run dev
```

## Tests

```bash
npm test                   # website unit tests
npm run test:members       # website + member emulator tests
npm run test:rules         # Firestore security rules tests (needs Java)
npm --prefix cms test      # CMS unit tests
npm --prefix mcp test      # MCP server unit tests
```

Every pull request runs these plus lint and builds (`.github/workflows/ci.yml`). CodeRabbit, a GitHub app, adds an AI review as advice; if it doesn't start by itself, comment `@coderabbitai review`.

## Deploying

- **Website:** merge to `main` (Firebase App Hosting builds and deploys automatically).
- **Firestore & Storage:** `npx firebase deploy --only firestore:indexes` (wait until `READY`), then `npx firebase deploy --only firestore:rules,storage`.
- **MCP server:** `npx firebase deploy --only functions:mcp`.
- **CMS & Hosting rules:** `cd cms && npm run build`, then `npx firebase deploy --only hosting`.

## Credits

Design pass with [unslop](https://github.com/heydamir/unslop) by Damir Sokolovsky (CC BY 4.0). Diagram made with [stack-diagram](https://github.com/caru-ini/stack-diagram).
