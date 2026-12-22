# Development workflow

## Repository and versions

Use local Git and Conventional Commit subjects, such as `feat: add distributor management` or `fix: prevent invitation replay`. Never commit `.env`, `.local`, `.tools`, dependencies, generated PDFs/mail, or operational logs. The remote is `joenathan17/csi-web-application`; keep the local repository-scoped SSH key and configuration outside Git.

If no personal Git identity is configured, the initial setup commit uses `CSI Project <csi-project@localhost>` for that commit only. Configure your own Git author identity before subsequent personal commits; setup does not change global identity settings.

Application versions use `major.minor.patch`. Increment patch for fixes/small implementation changes, minor for substantial compatible capabilities, and major for breaking contracts. The SRS's `0.2` is its document version and is independent of the application version.

## Updating application code

1. Read `AGENTS.md` and the relevant skills. Inspect current Git status.
2. Implement and verify the requested behavior. Update project status and relevant references when behavior or limitations change.
3. Review agent and skill guidance. Edit the existing relevant section when behavior changes. If guidance is still accurate, updating its version marker is enough to record review.
4. Run:

   ```powershell
   npm.cmd run project:update -- --bump patch --summary "Add distributor profile search" --reviewed
   npm.cmd run check
   ```

   `project:update` changes package and lock versions, adds a changelog entry, refreshes agent/skill review markers, and records the source fingerprint in `.agent`. It does not stage, commit, or publish. Use `--bump minor` or `--bump major` when appropriate. Read and refine the generated changelog entry if needed.

5. Run `npm.cmd run test:db` when changing database behavior. Run additional feature checks as implemented. Stage/commit only within the user's authorization.

For the initial baseline only, `npm.cmd run project:sync -- --reviewed` records the current version without incrementing it. After the first commit it refuses changed application source at the same version. Documentation-only fixes do not require a new application version.

## Guardrails and limits

`npm.cmd run project:check` validates the working tree. The pre-commit hook validates the staged index independently, so unstaged edits cannot mask an outdated staged version or guidance marker. Source changes require a version increase, a matching changelog entry, synchronized package/lock/agent/skill versions, and a matching source fingerprint. It also rejects staged secrets/generated files. The check is local, not a substitute for review or a test report.

The `.agent` file is a small machine-readable project index, while `AGENTS.md` is the automatic agent entrypoint. Skills are discovered in `.agents/skills/`; add new ones to `.agent`. Keep instructions concise and move substantial conditional detail to linked references. Do not duplicate requirements or create one skill per small feature.

## Fresh checkout

Provide Node.js and Git, run `npm.cmd ci`, then `npm.cmd run repo:setup` to enable the repository's hook. The hook can use Node on PATH or this project's portable Node installation. Tool binaries and database files are deliberately not stored in Git. See the root README for this machine's local runtime activation and database lifecycle.

For a configured database, run `npm.cmd run db:migrate` before application/database integration checks. Migration files are ordered SQL files with stored checksums; never rewrite one already applied. Add a forward migration instead.

## Running and validating

`npm.cmd run setup` applies migrations and creates the first local administrator with username `admin` if absent. Its generated login is saved in ignored `.local/first-login.txt`. To create another account from the terminal, set `CSI_NEW_USER_PASSWORD` in the current process, run `npm.cmd run user:create -- --username name --email name@example.com --name "Full Name" --role logistics`, then remove that environment variable. The staff-account UI is the normal administrator path. Both username and contact email are required for custom CLI accounts.

Staff sign-in accepts `username` and `password`; email is not a fallback identifier. New accounts and password changes accept 8-128 characters, using shared bounds across the UI, API, and provisioning CLI. Usernames are trimmed and stored lowercase, with 3–32 ASCII letters/digits/dots/underscores/hyphens and an alphanumeric first character. Migration 004 derives existing usernames from email prefixes, sanitizes/truncates/pads them to that format, and appends deterministic numeric suffixes for collisions in creation order. It preserves IDs, hashes, roles, active status, and sessions. An administrator can rename a migrated account in Staff accounts; username/access updates revoke its sessions. The CLI preserves an existing account/password and refreshes only the username label in a matching existing local credentials file. Passwords are never printed.

Distributor numbering is initialized and advanced through the administrator settings screen, using the last business number supplied by the existing app. Never seed a real counter with test values. Advances use the same row lock as allocation and cannot be below the current counter or the highest reservation. The allocator locks its singleton row, reserves the number, and creates the distributor in the same transaction. The reservation table deliberately has no cascading distributor foreign key so hard deletion cannot release a number. Existing numeric codes are reserved by migration; duplicate numeric codes (including variants such as `007` and `7`) require resolution before migration. New normal UI records receive their code automatically. API-created legacy records may supply an existing code; numeric imports reserve it and advance an initialized counter when higher. Assigned codes cannot be edited. Legacy records without a code remain unchanged by profile edits. The numeric range is limited to JavaScript's safe positive integer range, with a minimum display width of three digits.

`npm.cmd run build` type-checks client/server, compiles the server, and builds the React UI. `npm.cmd start` serves both on port 3000 under `/CSI/`, with the durable worker in the same process. `npm.cmd run dev` runs source with reload; rebuild the frontend after UI edits. For Vite hot reload, use `npm.cmd run dev:ui` alongside the source server and set `PUBLIC_BASE_URL=http://127.0.0.1:5173/CSI/` in the backend environment so origin checks and generated invitations match the browser. Vite deliberately does not load the server `.env`.

- `npm.cmd run check`: type-check, unit/adapter/logging/governance tests, and working-tree consistency.
- `npm.cmd run test:db`: audit transaction checks and disposable-schema business tests, including username migration/collisions, CLI credential preservation, login normalization/rate limits, session revocation, concurrency, immutable snapshots, OTP limits, authorization, PDF failure/retry, exports, and separate deletion approval.
- `npm.cmd run test:browser`: an isolated database/app server and real browser flow, with desktop/mobile screenshots under ignored `.local/browser-tests`. Windows uses installed Edge by default. Elsewhere install Chromium with `npx.cmd playwright install chromium` and set `BROWSER_CHANNEL=chromium`. Screenshots and browser fixtures are synthetic; no live company API calls are made.

The browser check visits every staff table with populated history, invitations, processing tasks, deletion requests, accounts, and audit records. It checks the 1440px table view and reflow at 960, 800, 390, and 320 CSS pixels, including long names, unbroken text, emails, all cell values, header associations, and action bounds. A 320 CSS pixel viewport exercises layout space equivalent to a 1280px browser at 400% zoom; this does not replace assistive-technology or complete WCAG acceptance testing. Reflow uses available container width, with an earlier switch for tables containing more columns.

Keep PostgreSQL running for database/browser tests. They use generated schemas under the configured development database and drop only their own schemas. Never point development tests or demo seeding at a production database.

## Deployment configuration boundary

Use a supported Node runtime, a separate PostgreSQL connection with least privileges, `NODE_ENV=production`, `PUBLIC_BASE_URL=https://www.indofoodinternational.com/CSI/`, a protected 32-byte base64 `APP_ENCRYPTION_KEY`, and IOD email/storage credentials. Apply migrations with a schema-owner role before running the service; the runtime role should not own schema changes in production. Preserve the application encryption key with protected recovery material. The app requires HTTPS for production public URLs and company adapters.

The initial process uses in-memory request rate limits and no trusted proxy headers. Size/configure this for the company entry point before production; shared rate limiting and multiple app instances need a separate deployment design. Service installation, proxy trust, routing, firewall rules, TLS, backups and external alert delivery are outside this local build. Do not expose the development server or local previews publicly.
