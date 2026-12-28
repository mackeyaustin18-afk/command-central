# Command Central
This repository is a **public static dashboard shell**, not a private business data service. It is intentionally disconnected. Serve `index.html` with an ordinary static web server. The existing GitHub Pages deployment is unchanged until a reviewed commit is merged and deployed.

## What changed
- Portfolio overview separates revenue projects from browser-local notes. Figures and approvals stay unknown until a current authorized source is available. Nothing is dispatched.
- Removed the operational snapshot from **new** public files, retired sample business data, removed unique private links and disabled personal Google access in the public build. An old public snapshot remains in Git history/caches; this change is not retroactive deletion. Review any historical exposure separately.
- Local Notes preserve existing valid localStorage records and edit only a project’s primary link; other links remain. Anyone using the same browser profile may see notes. They are not cross-device or shared agent records. Do not store secrets there.
- Security patch: no inline executable event handlers, no persistent Google token, purge the old stored token at startup, use safe text/URL handling. Optional pre-existing read-only Google functionality is disabled by default. The public build never asks for Google access.
- Trading remains isolated. No household finances, live trading, agent credentials, customer data, private links or result contents are bundled. No old sync API integration.

## Private deployment contract (not provisioned)
A future **authenticated private HTTPS host** must serve the dashboard and its separate authenticated endpoint on the same origin. A private repo alone does not protect personal public GitHub Pages. Never enable these options in a publicly accessible static deployment. The server, not JavaScript or a sign-in overlay, must enforce identity and per-project scope, deny unauthorized access, prevent caching, redact secrets from logs, and return a JSON response with `Cache-Control: no-store`. Use separate credentials/scopes per agent/project. Do not persist sensitive data in frontend code or browser storage. Set CSP/COOP and framing controls as HTTP response headers on the private host; meta CSP cannot enforce frame-ancestors.

Only after independent server auth tests pass, the **private host's own untracked runtime configuration** may set `PRIVATE_OPS_ENABLED: true` and `OPS_ENDPOINT: '/api/command-central/status'`. The static adapter rejects common public-host suffixes, all other paths, cross-origin and redirects. This client check is defense in depth, not proof of private hosting. It sends a same-origin GET with session cookies, no bearer/agent keys; it never fetches public status.json. Require 401/403 without a valid authorized session. Optional personal Google connection requires the private runtime config's existing OAuth client ID and authorized redirect/origin; it does not add scopes, remains separate and keeps short-lived tokens in memory. Real popup and consent flows have not been tested.

Expected **version 1 private** response shape (illustrative schema only, no live data):
- `schema_version: 1`, `mode: "private"`, `generated_at`: ISO UTC timestamp, `sources`: object.
- Each source `portfolio`, `services`, `agents`, `approvals` has `observed_at` (ISO UTC) and `rows` array.
- Every row is project-scoped: `project_id` one of `pawzen`, `rustic`, `services`, `common-folk`. No household or trading data.
- Portfolio row: `observed_at`, `currency: "USD"`, `period: "YYYY-MM"` (current UTC calendar month), `revenue`, `cost` (actual finite amounts or null), `next_action`, `blocker`. Net is computed only if both actual values are supplied. Portfolio total requires all four reported values.
- Services row: `name`, `observed_at`, `status` (up/degraded/down).
- Agents row: `name`, `heartbeat_at`, `status` (green/yellow/red), `assignment`, `blocker`, `result`, `budget`, `currency`. Use appropriate redaction before return.
- Approvals row: `title`, `status` (pending/approved/rejected/cancelled), and `observed_at` per row; no action controls. Invalid/stale/truncated approval rows mean coverage is unknown or incomplete. Pending scope verification belongs on server.
- Timestamp age >15 minutes, missing/malformed timestamps, timestamps >60 seconds into future, missing records, auth failures, no-store absence or network errors are shown as stale/unknown/offline/sign-in required. Stale amounts are not displayed as zero. A refresh invalidates previous data before checking. No full results stored in frontend persistence.

## Validation
```sh
node --check app.js
node --check ops.js
node --test test/*.test.js
```
On an isolated static origin, load the main entry page at desktop and phone widths and verify public mode shows unknown values and dispatch disabled, no request to /status.json, no credentials or Google login, and local-only task/edit controls function. For fixture tests use only synthetic private data. No live tests or deployments without approval.

Before deployment, check legacy snapshot writer/cron is stopped or redirected to private storage; never overwrite the redacted manifest with real data. After approved release, directly verify the deployed manifest and actual warm reload, fresh anonymous session, absence of private files, source timestamp labels and no external job dispatch. Review old Git history and cached replicas separately; do not claim eradication. For production jobs, first provision and verify the persistent private backend, then test one public-data assignment with end-to-end response, restart, and identical job-ID replay proving once-only execution. Existing bridge, other agents and trading are untouched.
