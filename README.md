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
