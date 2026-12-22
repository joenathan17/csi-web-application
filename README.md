# Customer Shipping Information application

CSI is a working local web application for Logistics: database-backed staff access, distributor management, verified invitations, the supplied Customer Shipment Instruction form, versioned PDFs, reports, and separate deletion approval. See [project status](./docs/project-status.md) for implemented behavior and remaining external dependencies, and [template mapping](./docs/csi-template.md) for the fifteen shipment sections.

Staff tables adapt to the available space: wider views show columns, while smaller windows, mobile displays, and zoomed layouts show labeled cards with the same values and actions.

## Run the application

Activate the tools as described below, then run:

```powershell
npm.cmd run db:start
npm.cmd run setup
npm.cmd run build
npm.cmd start
```

Open **http://127.0.0.1:3000/CSI/** and sign in with a **username and password**. The default first administrator username is **admin**. Login details are saved privately in `.local/first-login.txt`; setup preserves an existing account/password and updates that file's username label when migrating older local details. Change the initial password using the account button after signing in. Stop a foreground application with Ctrl+C. This is local development, not a production deployment.

Administrators assign usernames when adding staff accounts and can update them through **Staff accounts → Manage access**. Usernames contain 3–32 letters, numbers, dots, underscores, or hyphens and start with a letter or number; matching ignores case. Staff email addresses remain contact details. A username/access change ends that account's active sessions.

Before creating new distributors, an administrator enters the **last distributor number from the existing app** in **Settings → Distributor numbering**. CSI then assigns the next number on creation, displayed with at least three digits. Enter `7` to start at `008`, or `0` to start at `001`. Use only the confirmed real value. Admins can advance the counter from Settings whenever the existing app has issued higher numbers; they cannot move it backward. Use each assigned number when creating that distributor in the existing app. Assigned numbers remain reserved after deletion.

To explore the app, `npm.cmd run demo:seed` adds four sample distributors labeled `DEMO-001` through `DEMO-004`. The development-mail screen shows invitation and code previews to authorized staff; nothing is sent to a real mailbox with the local adapter. Open an invitation in a separate tab, read its code in development mail, complete the shipment form, and refresh the distributor history for the PDF. Earlier sample invitations still open their original version.

## Installed environment

The following runtimes are installed locally for Windows development. The separate authorized Ubuntu deployment is documented in [VPS operations](./docs/vps-deployment.md), including its environment comparison, private storage, service, and suggested public URL.

| Component | Installed version / purpose |
| --- | --- |
| Node.js | 26.13.1 LTS; includes npm 11.20.0 |
| PostgreSQL | 18.7; development server and `psql`, `pg_dump`, `pg_restore` tools |
| Git for Windows | 2.56.1 (MinGit); local source version control |
| TypeScript | Strict configuration in [tsconfig.json](./tsconfig.json) |
| React, React DOM, Vite | Frontend and build tooling |
| Fastify | Backend with cookie, security-header, rate-limit, and static-file plugins |
| pg, Zod | PostgreSQL driver and validation |
| PDFKit, ExcelJS | PDF generation and Excel exports |
| Lucide React | Interface icons |
| Node test runner, Playwright | Unit, database, and browser regression checks |

Exact dependency versions are locked in [package-lock.json](./package-lock.json). ExcelJS's UUID dependency is overridden to the compatible, patched CommonJS release line; keep this override until an upstream release removes the older dependency.

## Use the environment

Open PowerShell in this directory and activate the project tools for that terminal:

```powershell
Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass
. ./scripts/Use-Environment.ps1
node --version
npm.cmd --version
psql --version
git --version
```

The execution-policy setting and activation affect only the current terminal; no persistent policy is changed. Repeat them in new terminals. Use `npm.cmd` to avoid PowerShell execution-policy restrictions on npm's script shim.

Start the local database after a reboot or after stopping it:

```powershell
npm.cmd run db:start
npm.cmd run env:check
npm.cmd run typecheck
```

Check or stop it:

```powershell
npm.cmd run db:status
npm.cmd run db:stop
```

The database runs as a user process, not an automatically starting Windows service. It listens only on `127.0.0.1:5432`, uses SCRAM-SHA-256 password authentication, and stores timestamps in UTC. The application connects to `csi_development` using the non-superuser `csi_app` role. This development role owns its database so it can run future schema migrations.

Connection settings and the generated application password are in the ignored local `.env` file. Do not commit or share it. Local PostgreSQL administrator credentials are in `.local/postgres-admin.credential.xml`, encrypted using Windows DPAPI for the current Windows user. The initializer preserves an existing `.env` and never replaces an existing cluster. The database data is in `.local/pgdata`; keep it when cleaning build outputs.

The working local adapters store generated PDFs in `.local/files` and private email previews in `.local/mail`. The encrypted outbox uses a key generated once in `.local/app-encryption-key` for development. Preserve this key with the database; losing it prevents delivery of pending encrypted emails. Production requires a separately protected `APP_ENCRYPTION_KEY` and either IOD or explicit private filesystem storage. Without mail credentials, `EMAIL_DRIVER=disabled` blocks invitations and codes instead of creating production previews. Company API credentials remain blank until supplied.

## Reinitialize configuration only when needed

The installation already initializes the development database. To rerun the idempotent initialization check:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/Initialize-Database.ps1
```

Do not copy local development credentials into production. The original company profile uses a separate PostgreSQL server and `https://www.indofoodinternational.com/CSI/`, with infrastructure and certificates managed outside this project. The authorized VPS profile has separate PostgreSQL roles/database on the existing host and preserves `/CSI/` under its own public URL.

## Version control, logs, and agent skills

The application version is tracked in [package.json](./package.json), with changes recorded in [CHANGELOG.md](./CHANGELOG.md). Git is initialized on `main` and connected to [the GitHub repository](https://github.com/joenathan17/csi-web-application); the pre-commit hook checks the staged version, changelog, agent/skill review markers, and source fingerprint.

[AGENTS.md](./AGENTS.md) is the agent entrypoint. [.agent](./.agent) indexes the project version and skills in [.agents/skills](./.agents/skills/). Every source/configuration update requires a version increase and a review of both instructions and skills. Review markers record that review without adding repetitive guidance.

```powershell
npm.cmd run db:migrate
npm.cmd run test:db
npm.cmd run test:browser
npm.cmd run check
```

After implementing a change and reviewing the guidance:

```powershell
npm.cmd run project:update -- --bump patch --summary "Describe the behavior change" --reviewed
npm.cmd run check
```

See [development workflow](./docs/development.md) for browser prerequisites, fresh-checkout setup, and deployment configuration; [logging rules](./docs/logging.md) covers operational JSON logs and transaction-bound database audits. The production template, live company API validation, deployment acceptance, and complete security/accessibility verification remain pending.

## Distribution sources

- [Node.js official downloads](https://nodejs.org/en/download/)
- [PostgreSQL Windows distributions](https://www.postgresql.org/download/windows/)
- [EDB Windows binaries](https://www.enterprisedb.com/download-postgresql-binaries)
- [Git for Windows official distributions](https://git-scm.com/install/windows)

Runtime archives are verified against the publishers' SHA-256 checksums before use.
