# Hosting and administration

The Cloudflare Worker `family-tree-visualiser` serves the [public editor](https://family-tree-visualiser.dcprojects.workers.dev/) directly at `/`. Visitors need a desktop browser with at least 1024 × 600 pixels of viewing space. Smaller windows and mobile devices show the desktop requirement and the usage guide. Only `/admin` requires a passphrase.

## Run and test locally

For the editor alone, use `npm start` as described in the [README](../README.md). To include the Worker and admin console, use Node.js 22.12 or newer and follow these steps.

1. Run `npm ci` and install Chromium with `npx playwright install chromium`. To use installed Chrome instead, set `$env:BROWSER_CHANNEL = 'chrome'` in PowerShell.
2. Create an ignored `.dev.vars` containing `ADMIN_PASSPHRASE=<local test passphrase>`. Use a separate value for local testing. Keep secret files out of Git.
3. Run `npm run dev:hosted` and visit the printed address. Check that the editor opens immediately. Open `/admin` on the same origin, sign in and refresh to see the counts. Wrangler stores local counters and admin sessions under `.wrangler/`. Family trees stay in the browser.
4. Run `npm test`, `npm run test:editor` and `npm run test:hosted`. Leave `FAMILY_TREE_SMOKE_URL` unset for local checks. The hosted suite starts an isolated local Worker with temporary storage, browser profiles and a random admin passphrase. It uses fictional records.

## Read the usage console

For production, open the [admin console](https://family-tree-visualiser.dcprojects.workers.dev/admin) and use the deployed Worker’s `ADMIN_PASSPHRASE`. For local development, use `/admin` at the address printed by Wrangler and the local passphrase. A temporary preview can override that value for one run. If a saved password fails, check the hostname and which server is running before changing any credentials.

The admin session uses a Secure, HttpOnly cookie. Sessions expire after eight hours. **Sign out** invalidates the session immediately. Login attempts are rate limited. If the secret is missing, new sign-ins fail and the public editor remains available.

Refresh to see today’s totals, the last 7 and 30 days, and a daily breakdown for the last 7 days. Periods follow UTC calendar days and include today. Days before counting began display zero.

| Counter | What the Worker counts |
| --- | --- |
| Page loads | Successful GET requests for `/` or `/index.html` from any device |
| Editor loads | Successful GET requests for `/app.mjs`, which the page normally requests after the desktop check passes |

Reloads, bots and direct file requests can contribute. The counts cannot tell you how many distinct people visited, created a tree or saved changes. Counting runs in the background, so a failed write may leave a gap without interrupting the editor.

The Worker stores a date and two aggregate counts per day. The console displays up to 30 days of history. Older totals remain in storage. No usernames, addresses, visitor IDs or tree data go into the counters. Cloudflare request logs and login rate limiting are separate from these totals.

## Upgrading from the approval-based release

- Keep the same HTTPS origin so that returning visitors can reopen their browser saves. The server cannot recover a tree. Before changing origins, give visitors time to download a full JSON backup and reopen it at the new address.
- The Worker retains the existing `ACCESS` binding, `AccessRegistry` class and migration. It uses a separate SQLite-backed Durable Object named `usage` for counters and admin sessions. The old `approvals` object remains untouched. The Worker ignores the former roster. The retired `/request` and `/admin/decision` routes return 404. Existing device cookies are ignored and no new visitor cookies are issued.
- Keep the existing admin secret. Administrators must sign in again after the switch. Old visitor permissions have no effect. Anyone using a browser profile with a saved tree can open it.

## Publish and verify a release

1. Check the intended Cloudflare account with `npx wrangler whoami` and confirm the Worker name and bindings in `wrangler.jsonc`. Use `npx wrangler login` if needed. Keep Worker-first routing so that responses receive the configured headers and eligible requests are counted.
2. Run the local tests and `npm run deploy -- --dry-run` to check packaging.
3. For an existing Worker with the secret configured, use `npm run deploy` when ready to publish. For a new installation, store a strong unique passphrase in a password manager and supply it in an ignored `.env.production` file containing only `ADMIN_PASSPHRASE=<passphrase>`. Publish with `npm run deploy -- --secrets-file .env.production`. To rotate the secret, use `npx wrangler secret put ADMIN_PASSPHRASE`. Existing sessions can remain valid until sign-out or expiry.
4. In a fresh desktop profile, open the published URL, save a fictional tree, restart the browser and resume the tree. Confirm mobile visitors see the desktop message and can read the guide.
5. Confirm a signed-out visit to `/admin` shows only the sign-in form. Sign in, refresh to check the counters, then sign out. Check the URLs in the README, this guide and the GitHub About panel against the address printed by Wrangler.
