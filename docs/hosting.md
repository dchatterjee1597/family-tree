# Hosting and managing access

The hosted editor runs at the root of a Cloudflare Worker named `family-tree-visualiser`. Static assets are served through the Worker so it can check access. The SQLite-backed `AccessRegistry` Durable Object stores device approvals and short-lived administrator sessions. Family records and imports stay in the visitor’s browser. Keep the site on the same HTTPS origin to preserve access to browser saves.

## Test locally

1. Use Node.js 22.12 or newer and run `npm ci`.
2. Create an ignored `.dev.vars` with a local-only `ADMIN_PASSPHRASE` value. Run `npm run dev:hosted` and open the printed local address. Use the same hostname throughout.
3. In separate browser profiles, visit the home page to request access and `/admin` to approve it. Reload the visitor’s page to open the editor. Wrangler keeps local development approvals in `.wrangler/`.
4. Run `npm test`. For the browser suite, install Chromium with `npx playwright install chromium` and run `npm run test:hosted`. To use an installed Chrome instead, set `$env:BROWSER_CHANNEL = 'chrome'` in PowerShell. The suite uses temporary profiles, a temporary admin secret and its own local approval database.

## Publish

1. Authenticate with the intended Cloudflare account using `npx wrangler login` and verify with `npx wrangler whoami`. Enable a workers.dev subdomain in the account if needed.
2. Save a unique random admin passphrase in your password manager. For the initial deployment, prepare an ignored `.env.production` file containing only `ADMIN_PASSPHRASE=<your passphrase>`. Store it privately. Run `npx wrangler deploy --dry-run`, then `npm run deploy -- --secrets-file .env.production` to publish code, assets and the secret together. The initial migration creates the approval registry. Subsequent code deployments can use `npm run deploy`; use `npx wrangler secret put ADMIN_PASSPHRASE` to rotate the passphrase.
3. Record the HTTPS URL printed by Wrangler in the repository README. Open the URL in a fresh profile, request and approve a test visitor, save a fictional tree and reopen it. Revoke the test visitor and verify that a fresh visit requires approval. Share the root URL with visitors.

## Operate the site

- Open `/admin` and sign in to see pending, approved, declined and revoked devices. Use the request time and ID to distinguish devices with the same username. Decisions take effect on the next editor request. Pages already open can retain their locally loaded tree.
- Approve, decline, revoke or restore approval from the roster. Administrator sessions expire after eight hours. Sign out when finished.
- The device cookie lasts one year and renews on an approved visit to the home page. Clearing it requires a new request. Device saving and approval are independent. A visitor can disable saving and retain access.
- The browser’s full JSON backup is the recovery and transfer format. The server has no family-tree copy to recover. If you change the website’s address, give users time to export and reopen backups at the new address.
