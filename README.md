# St. Mary's Coptic Orthodox Church website

The website of St. Mary's Coptic Orthodox Church in Palatine, Illinois, and the admin app used to edit it.

- **Website:** https://stmarychicago.web.app
- **Admin (CMS):** https://admin-stmarychicago.web.app

## How it works

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/architecture-dark.png">
  <img src="docs/architecture.png" alt="Architecture: visitors use the Next.js website on Firebase App Hosting, which reads Firestore and the YouTube sermon feed; admins sign in to FireCMS with Google, write to Firestore and Cloud Storage, and each save refreshes the website; pushes to GitHub main deploy the website.">
</picture>

An interactive copy of the diagram is in [`docs/architecture.html`](docs/architecture.html).

- **Website** (`app/`, `components/`, `lib/`): Next.js, deployed by Firebase App Hosting on every push to `main`. Pages read content from Cloud Firestore and cache it for up to a day. `stmarychicago.web.app` is a Firebase Hosting site that forwards every request to it (see `firebase.json`), with pages cached for at most 60 seconds.
- **Admin** (`cms/`): a FireCMS app on Firebase Hosting. Editors sign in with Google; only emails listed in the Firestore `admins` collection get in.
- **Instant updates:** after every save or delete, the admin calls the website's `/api/revalidate` endpoint, which checks the editor's sign-in and refreshes that part of the site.
- **Files:** sermon audio, article PDFs and images are in Cloud Storage. Anyone can view them; only admins can upload.
- **Security rules:** `firestore.rules` and `storage.rules`. Site content is public to read; only admins can write.

## How the CMS works

Three diagrams, from saving a change to a visitor seeing it. Each has an interactive copy in `docs/`.

### 1. Saving content: sign-in, rules, files, refresh

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/cms-save-dark.png">
  <img src="docs/cms-save.png" alt="Admin saves in FireCMS with a Firebase ID token; Security rules check isAdmin (exists admins/{email}) and validate the fields before writing to Cloud Firestore. Image fields upload to Cloud Storage, whose rules also check the admin list, and callbacks delete unused files. After a save or delete, refreshSite() POSTs the collection and ID token to /api/revalidate, which re-checks the token with isAdminToken(), clears that collection's data-cache tag and revalidates the pages.">
</picture>

- **The ID token is the only credential.** FireCMS gets it from Firebase Auth (Google sign-in) and sends it with every Firestore write and every refresh request. Nothing else is shared between the CMS and the site.
- **Two independent checks.** Firestore's rules decide whether a write is allowed (`isAdmin()` looks up `admins/{email}`; per-collection validators check every field). `/api/revalidate` checks the token again (`isAdminToken()` reads that same admin document with the token) before touching the cache.
- **Files follow their entries.** `storageCleanup.ts` deletes files under `images/` and `archive/` when an entry is deleted or a file is replaced. Theme and Site Text are excluded because Draft and Live can share an image.
- **Refreshes are targeted.** `revalidateTag('firestore:<collection>')` drops only the changed collection's data; `revalidatePath('/', 'layout')` marks pages to rebuild on their next visit. If the call fails, the CMS shows a notice and the daily refresh catches up.

Interactive copy: [`docs/cms-save.html`](docs/cms-save.html)

### 2. Reading the site: four layers of caching

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/cms-cache-dark.png">
  <img src="docs/cms-cache.png" alt="A visitor's request goes to Firebase Hosting (CDN, s-maxage 60), then on a miss to the Next.js server on Cloud Run (App Hosting, one instance), which serves from the page cache (one day, homepage one hour), which rebuilds from the data cache (unstable_cache, tagged per collection), which queries Cloud Firestore when expired. Audio, PDFs and images load straight from Cloud Storage; the homepage reads YouTube RSS hourly; /api/revalidate clears the data-cache tag and the pages.">
</picture>

| Layer | Holds | Lifetime | Cleared by |
|---|---|---|---|
| Firebase Hosting CDN | whole pages | 60 s (`/_next/static` files: 1 year) | time only |
| Page cache (Next.js ISR) | rendered pages | 1 day, homepage 1 hour | `revalidatePath` on save |
| Data cache (`unstable_cache`) | one entry per collection, tagged `firestore:<name>` | 1 day | `revalidateTag` on save |
| Cloud Firestore | the content | — | — |

- **One server on purpose.** `apphosting.yaml` caps Cloud Run at one instance: page and data caches live on the instance, so a refresh must reach the instance that serves pages.
- **Article bodies are left out of the list cache,** which keeps each entry under Next.js's 2 MB limit; article pages load their text individually.
- **Media skips the server.** Sermon audio, PDFs and images are public Cloud Storage URLs fetched by the browser.

Interactive copy: [`docs/cms-cache.html`](docs/cms-cache.html)

### 3. Theme and Site Text: draft, preview, publish

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/cms-drafts-dark.png">
  <img src="docs/cms-drafts.png" alt="1: the admin saves the draft through Security rules (id in site or draft, isValidTheme) to theme/draft. 2: Preview POSTs the ID token to /api/preview, which checks it, enables Draft Mode (the __prerender_bypass cookie) and redirects to the preview page on hosted.app, which reads theme/draft uncached. 3: Publish copies the draft to theme/site. 4: refreshSite('theme') calls /api/revalidate, which clears the theme cache for the Next.js website that visitors use.">
</picture>

- **The token never appears in a URL.** Preview submits a hidden form (POST) to `/api/preview`, so the token stays out of browser history and logs.
- **Draft Mode is a cookie.** `/api/preview` calls `draftMode().enable()`, which sets `__prerender_bypass` (Secure, SameSite=None). With it, pages render per request and `getOneFresh` reads `theme/draft` and `siteText/draft` directly, skipping every cache.
- **Why preview opens on the hosted.app address:** Firebase Hosting (`stmarychicago.web.app`) strips every cookie except `__session`, so the Draft Mode cookie wouldn't survive there.
- **Live is read-only in the CMS.** Publishing copies the draft's values to `site` through the same rules (`id in ['site', 'draft']`), then refreshes the `theme` or `siteText` tag.

Interactive copy: [`docs/cms-drafts.html`](docs/cms-drafts.html)

## Editing content

Sign in to the admin with a Google account on the admin list. Existing admins can add others under **Admins**, using the person's Google email in lowercase as the ID.

## Development

```bash
npm install
npm run dev        # website at http://localhost:3000

cd cms
npm install
npm run dev        # admin at http://localhost:5173
```

Both read and write the live Firebase project (`stmary-website`).

### Deploying

- **Website:** merge to `main`; App Hosting builds and deploys it.
- **Admin and the stmarychicago.web.app front door:** `cd cms && npm run build`, then `firebase deploy --only hosting` from the repo root. This deploys the CMS to `admin-stmarychicago.web.app` (and the backup `stmary-website.web.app`) and the website's forwarding rules to `stmarychicago.web.app`.
- **Security rules:** `firebase deploy --only firestore:rules,storage`.

## Credits

Design pass with [unslop](https://github.com/heydamir/unslop) by Damir Sokolovsky (CC BY 4.0). Diagram made with [stack-diagram](https://github.com/caru-ini/stack-diagram).
