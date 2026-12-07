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

### Member sign-in

Parish members sign in on the website (`/sign-in`) with Google or an emailed link, and see their family at `/family`. The code is in `lib/members/`, `app/(member)/`, `app/api/member/` and `components/members/`.

- **Browsers never read the directory.** Every member read and write goes through the route handlers in `app/api/member/`. They use firebase-admin, verify the member's session on every request, and return or accept only member-safe fields (`lib/members/logic.ts`). Tier, visits, Data Health and other families never leave the server.
- **Session:** after Firebase Auth sign-in in the browser, `/api/member/session` swaps the ID token for a Firebase session cookie called `__session`. Firebase Hosting forwards only that cookie name, and makes it part of its cache key. Every request checks the cookie, including whether it was revoked. Signing out revokes the account's sessions on the server, so a copied cookie stops working at once.
- **Linking:** at sign-in, a living adult whose email equals the verified email (compared lowercased) is linked by setting their `uid`, and clergy get a `memberEvents` notice they can undo. Anyone else goes to `/onboarding`. There they either register a new family, which becomes a `directoryIntake` entry with `source: "Website"`, or ask to join a family by a parent's email; the request goes to that family's owner. The answer to that request is always the same, whether or not the family exists.
- **Name matches:** a member with no email match is also checked by name: Google's display name at sign-in, or the name they type in the onboarding form (for email-link sign-ins, which come without one). Names compare without case, accents, extra spaces or hyphens, and a nickname or Coptic name counts as the first name. Only living adults nobody has linked, in families that aren't archived, are considered. On exactly one match, the family's owner sees "<name> signed in and says they're <person> in your family. Is this them?" on the family page. Approve links them, with a `memberEvents` notice clergy can undo, and marks any family form they sent meanwhile as `merged` so it can't link them to a second family; if the person is the head or spouse, approving follows the transfer rule and the requester becomes the owner. A family with no owner is decided by clergy through the clergy endpoint. None or several matches, and nothing changes. Requests are kept in `memberNameMatches`, one per account, so only one is open at a time. One is written for every name checked, matched or not, and the requester always sees the same note ("If you're already listed in the parish directory, we've asked your family to confirm it's you. You'll get access once they do."), so trying names reveals nothing. A declined person isn't suggested to that account again, and a request whose person links another way meanwhile drops off the owner's list.
- **Owner:** each family has an owner, `ownerUid` on the household: the first member to sign in and link. The owner edits the address and the people who haven't signed in (children, adults without an account), adds children, shares single-use invite links (good for 24 hours), and approves or declines join and name-match requests.
- **Everyone else:** every linked member edits their own record (names, phone, email, birthday, occupation, interests) and never another linked member's. Members who aren't the owner see the family's member-safe details and edit only themselves. Pastoral data is never shown.
- **Invites:** an invitee claims any listed adult nobody has linked, except the head or spouse, or adds themselves; either way they join as a regular member. Claiming the head or spouse sends a transfer request to the owner. Approved, the claimant is linked and becomes the owner, and the old owner stays as a member. Declined, nothing changes, and the claimant sees the same neutral message.
- **Log:** every change is logged in `memberChanges`, plus `updatedAt` and `updatedBy` on the household.
- **Adults only:** a person is an adult at 18, going by birth date. Without one, only heads, spouses, parents and grandparents count as adults.
- **Not cached:** member pages and endpoints are `force-dynamic` and send `Cache-Control: private, no-store`.
- **Families with no owner:** a family nobody has signed in to yet has no owner, and undoing the owner's link (or the owner reposing) leaves one without. Join requests, transfer requests and name matches for such a family go to clergy instead, with the same rules the owner follows; approved, the member links and becomes the owner. Once the family has an owner again, the owner decides.
- **Clergy endpoint:** `GET /api/member/clergy` lists recent link, join and ownership notices, plus the name matches, join requests and transfer requests waiting in families with no owner. `POST { undo: id }` undoes a link or join, `POST { transfer: { hid, personId } }` makes another linked member the owner, for when the owner moved away, reposed, or stopped responding, `POST { nameMatch: { id, approve } }` decides a name match, `POST { joinRequest: { id, approve, personId?, relation? } }` decides a join request (link them to a listed adult, or add them with a relation), and `POST { transferRequest: { id, approve } }` decides a transfer request. All take a clergy or admin ID token, and answer the CMS's origins (CORS, in `lib/admin.ts`). In the CMS itself, the rules let only clergy and admins change `ownerUid`.
- **In the CMS (clergy and admins only; servants see none of it):** Directory > **Member activity** has two tabs. *Needs a decision* lists what's waiting in families with no owner, with Approve and Decline. *Recent links* lists who linked to which family, how (email, invite, join request, name match, transfer) and when, with Undo where it applies. Each family also has a **Website accounts** tab: who has linked an account, who the owner is, and **Transfer ownership** to another linked, current member. Both call the clergy endpoint with the signed-in user's ID token; the code is in `cms/src/directory/memberActivity.ts`, `MemberActivityView.tsx` and `AccountsView.tsx`.

**Running it locally:** member sign-in refuses to start outside App Hosting unless the emulators are set. That way a local run can never touch the real directory.

```bash
npx firebase-tools emulators:start --only firestore,auth --project demo-stmary-rules
FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099 \
NEXT_PUBLIC_MEMBER_PROJECT_ID=demo-stmary-rules NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099 \
npm run dev
```

To try the CMS screens locally, run the emulators with the CMS's project, so the website can verify the CMS's emulator sign-in, and point the CMS at the local site. `VITE_SITE_URL` is only read with the emulators on; a production build always calls the live site.

```bash
npx firebase-tools emulators:start --only firestore,auth --project stmary-website
FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099 \
NEXT_PUBLIC_MEMBER_PROJECT_ID=stmary-website NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099 \
npm run dev
cd cms && VITE_USE_EMULATORS=true VITE_SITE_URL=http://localhost:3000 npm run dev   # on http://localhost:5173
```

**Tests:** `npm test` runs the unit tests, and `npm run test:members` adds the emulator tests. `npm run test:rules` runs the Firestore rules tests.

**One-time setup in the Firebase console (project `stmary-website`):**
1. Authentication > Sign-in method: turn on **Google** (it is probably already on for the CMS). Under Email/Password, turn on **Email link (passwordless sign-in)**.
2. Authentication > Settings > Authorized domains: add `stmarychicago.web.app`, `stmary-website--stmary-website.us-east4.hosted.app`, `stmaryofchicago.org` and `www.stmaryofchicago.org`.
3. IAM: the App Hosting backend's service account (`firebase-app-hosting-compute@stmary-website.iam.gserviceaccount.com`) needs **Firebase Authentication Admin** to create session cookies, and **Cloud Datastore User** for Firestore.
4. Deploy hosting (`firebase deploy --only hosting`) to pick up the `private, no-store` header for member paths in `firebase.json`.
5. Apple sign-in is not set up yet. It needs an Apple Developer account and a Services ID.

### Deploying

- **Website:** merge to `main`; App Hosting builds and deploys it.
- **Admin and the stmarychicago.web.app front door:** `cd cms && npm run build`, then `firebase deploy --only hosting` from the repo root. This deploys the CMS to `admin-stmarychicago.web.app` (and the backup `stmary-website.web.app`) and the website's forwarding rules to `stmarychicago.web.app`.
- **Security rules:** `firebase deploy --only firestore:rules,storage`.

## Credits

Design pass with [unslop](https://github.com/heydamir/unslop) by Damir Sokolovsky (CC BY 4.0). Diagram made with [stack-diagram](https://github.com/caru-ini/stack-diagram).
