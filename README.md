# Customer Shipping Information application

This workspace contains the SRS, an installed development environment, and the versioning/logging/agent foundations. Application screens and business workflows have not been implemented yet; see [project status](./docs/project-status.md).

## Installed environment

The runtimes are installed locally in this project; no Windows services, machine-wide packages, or production infrastructure are changed.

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
| Vitest | Automated test tooling |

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

The local file-storage and email-preview directories are `.local/files` and `.local/mail`. These directories are ready for the application adapters; they are not active storage or email services yet. Company API credentials remain blank until supplied.

## Reinitialize configuration only when needed

The installation already initializes the development database. To rerun the idempotent initialization check:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/Initialize-Database.ps1
```

Do not copy local development credentials into production. Production will use a separate PostgreSQL server and `https://www.indofoodinternational.com/CSI/`; its infrastructure and certificates are managed outside this project.

## Version control, logs, and agent skills

Application version `0.1.0` is tracked in [package.json](./package.json), with changes recorded in [CHANGELOG.md](./CHANGELOG.md). Git is initialized on `main`; the repository's pre-commit hook checks the staged version, changelog, agent/skill review markers, and source fingerprint.

[AGENTS.md](./AGENTS.md) is the agent entrypoint. [.agent](./.agent) indexes the project version and skills in [.agents/skills](./.agents/skills/). Every source/configuration update requires a version increase and a review of both instructions and skills. Review markers record that review without adding repetitive guidance.

```powershell
npm.cmd run db:migrate
npm.cmd run test:db
npm.cmd run check
```

After implementing a change and reviewing the guidance:

```powershell
npm.cmd run project:update -- --bump patch --summary "Describe the behavior change" --reviewed
npm.cmd run check
```

See [development workflow](./docs/development.md) for versioning and fresh-checkout setup, and [logging rules](./docs/logging.md) for operational JSON logs and transaction-bound database audits. These components are ready for future application routes/workers to use; no public application is serving yet.

## Distribution sources

- [Node.js official downloads](https://nodejs.org/en/download/)
- [PostgreSQL Windows distributions](https://www.postgresql.org/download/windows/)
- [EDB Windows binaries](https://www.enterprisedb.com/download-postgresql-binaries)
- [Git for Windows official distributions](https://git-scm.com/install/windows)

Runtime archives are verified against the publishers' SHA-256 checksums before use.
