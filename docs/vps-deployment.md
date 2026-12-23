# CSI VPS deployment and operations

The user authorized inspecting and deploying CSI to the existing VPS on 2026-12-11, including adjustments to use its established application layout. This is an alternative hosting profile to the original Windows/company-domain design; it does not change that company's DNS or certificates. After the earlier reverse-proxy exclusion required clarification, the user explicitly approved adding `/CSI/` to the existing HTTPS site. This authorization is limited to CSI's route and service.

## Current deployment

Release `0.4.17-20261223T145554Z` is active as an enabled `csi.service` on `127.0.0.1:3002`, published at https://apps.intlops.digital/CSI/. It was upgraded from `0.4.16-20261223T141904Z` with the current installer on Ubuntu 26.04.1: the Linux build, 30 unit/governance checks, and 27 isolated database checks passed, and no new migration was needed. Live checks covered health, assets and their cache/compression headers, security headers, the invite deep link, cross-site rejection, test-account sign-in and logout, CSV/XLSX exports, and one stored PDF read through IOD. The release is read-only to the service and build accounts; the distributor counter, row counts, neighboring services, and root page were unchanged. The pre-upgrade database, settings, and data backup is `/opt/apps/csi/backups/pre-0.4.17-20261223T145554Z`, and release metadata is `/etc/apps/csi/deployments/0.4.17-20261223T145554Z.json`. IOD storage and email settings are unchanged; no live test email was sent.

On a protected update, verify the `csi` service account can traverse and read the built entry point and assets after ownership changes. Confirm the neighboring API's status and service identity rather than comparing timestamped health responses byte for byte.

The HTTPS server includes `/etc/nginx/snippets/csi.conf`; only `/CSI` and `/CSI/` were added. The protected pre-change virtual-host backup is `/etc/apps/csi/nginx-before-20261211T093945Z.conf`. Nginx validation passed before a graceful reload, and the existing root page checksum and API health were verified unchanged across that reload. Preserve subsequent changes if restoring routing; do not blindly replace the whole shared virtual host from an older backup.

## Inspected environment and decisions

| Item | VPS observation | CSI deployment |
| --- | --- | --- |
| OS | Ubuntu 26.04.1 LTS, x86-64 | Linux-compatible compiled server and Linux font |
| Capacity | 7.7 GiB RAM, about 7 GiB available; 92 GiB disk available at inspection | Sufficient for the initial single-instance deployment; load acceptance remains separate |
| Runtime | Initially Node 22.22.1; another operation installed/relocated Node 24.24.0 during verification | CSI selects checksum-verified Node 24.24.0 through its own runtime link; do not alter shared runtime |
| Database | PostgreSQL 18.7 on loopback | Separate `csi` database, runtime role `csi`, migration owner `csi_owner` |
| Existing hosting | Nginx with valid certificate for `apps.intlops.digital`; root/API routes already used | Add only `/CSI` and `/CSI/` routing to backend `127.0.0.1:3002` |
| Persistent storage | Application convention `/opt/apps/<app>`; no separate object/SMB mount found | Private persistent filesystem files, separate from code releases |
| Mail/company API | Existing Interview app had email disabled and blank bridge credentials at inspection | User-supplied CSI settings authenticate; IOD email configured, real delivery still untested |

The active URL is `https://apps.intlops.digital/CSI/`. It uses an existing hostname/certificate and requires no additional DNS. `https://csi.intlops.digital/CSI/` could provide a dedicated hostname later, after DNS and certificate configuration. The agreed company URL remains another deployment-specific setting; the `/CSI/` application path is preserved throughout.

## Layout

| Path | Purpose / access |
| --- | --- |
| `/opt/apps/csi/runtime/current` | CSI Node 24 selector; currently resolves to verified `/usr/local/lib/nodejs/node-v24.24.0-linux-x64` |
| `/opt/apps/csi/releases/<version>-<UTC timestamp>` | Immutable release code/dependencies after successful build and checks |
| `/opt/apps/csi/app` | Symlink to the active release |
| `/opt/apps/csi/data/files/csi/<UUID>-<initial-name>/<submission-UUID>.pdf` | Persistent PDF storage; private service-owned files, authenticated app downloads |
| `/opt/apps/csi/data/mail` | Reserved private path; production mail previews remain forbidden |
| `/opt/apps/csi/backups` | Protected backup destination; no nightly backup schedule is claimed yet |
| `/etc/apps/csi/app.env` | Runtime DSN/encryption key/settings; root:csi 0640 |
| `/etc/apps/csi/migration.env` | Separate production owner DSN (`csi_owner`); root-only 0600 |
| `/etc/apps/csi/verify.env` | Disposable-test database DSN (`csi_verify_owner`, no `csi` access); root-only 0600 |
| `csi-deploy` (system account) | Builds and tests releases; owns `/opt/apps/csi/build-cache`; not the service account |
| `csi-migrate` (system account) | Migrates production and creates the first admin; never runs build code |
| `/etc/apps/csi/first-login.txt` | First admin credentials; root-only 0600, never copied to Git or chat |

The runtime role has CRUD/sequence access and database CONNECT/TEMPORARY, with no superuser, schema ownership, role creation, or database creation. Owner default privileges grant new migration tables to the runtime role. The separate `csi_verify` database is for generated-schema tests; it contains no production data.

## Provision and deploy

Review [provisioning](../deploy/linux/provision.py), [release installation](../deploy/linux/install-release.sh), [systemd service](../deploy/linux/csi.service), and [Nginx snippet](../deploy/linux/nginx-csi.conf). They use fixed CSI paths and must not be pointed at another app's directories.

1. Inspect the host and preserve existing work. Select a checksum-verified Node 24 Linux x64 runtime through CSI's runtime link. Use an existing verified runtime or install privately under CSI; never upgrade shared Node solely for CSI. If another operation relocates the selected runtime while checks run, repeat all affected checks against the resolved binary before publication.
2. Provision the dedicated accounts, databases, and protected configuration with `python3 provision.py --public-url https://apps.intlops.digital/CSI/ --email-driver disabled`. It refuses to overwrite existing CSI credentials or adopt unexpected database roles.
3. Transfer a reviewed source archive that includes the current uncommitted app changes, package lock, build config, migrations, tests, maintenance files, and skills. Exclude `.git`, `.tools`, `.local`, `.env`, databases, generated files, and private credentials. Record the archive hash and source fingerprint outside the source tree.
4. Run `bash install-release.sh <version>-<UTC timestamp> /opt/apps/csi/downloads/<archive>.tar.gz`. Installation creates `csi-deploy` and `csi-migrate` if missing and, as `csi-deploy`, runs `npm ci`, required checks/build, migrates `csi_verify`, and runs database regressions there. It then removes that account's processes and scheduled jobs, makes the release read-only to it, and applies forward migrations to `csi` as `csi-migrate`, still without root. A new admin login is saved to `/etc/apps/csi/first-login.txt`, or to `first-login-<release>.txt` if that exists. Build dependencies remain trusted code: one that rewrote the application's libraries would still run with production database access. It refuses a `verify.env` that does not use `csi_verify_owner`; on such a host run `python3 upgrade-verify-role.py` (from `deploy/linux/`) once. That keeps the old test database under a `csi_verify_retired_*` name for review. `csi-deploy` must be able to traverse to the release directory and run the Node runtime. It bootstraps a separate admin without changing any Windows account or password, protects code, switches the app link, and starts only `csi.service`.
5. Only after explicit approval, include the Nginx snippet in the existing HTTPS server, after a protected backup of that config. Validate `nginx -t` before reloading. Its proxy preserves `/CSI/`, replaces forwarded headers, and turns off URI access logging because invitation URLs carry credentials. If approval is not given, provide the reviewed snippet to the external routing owner and keep CSI private.
6. Verify the new site and unchanged existing site. Read-only smoke checks must cover HTML/CSS/JS, deep-link fallback, health/database access, authentication/cookies/CSRF, export permissions, filesystem read/write/delete, service ownership, and active listeners. Do not send real invitation/test emails without authorization.

The new code can use production filesystem storage only with `STORAGE_DRIVER=filesystem` and an explicit absolute `STORAGE_DIRECTORY`. It retains opaque secure-cookie sessions, server-side permissions, strict HTTPS URL validation, protected encryption keys, and no development mail route. `TRUST_PROXY=loopback` is correct only when Nginx (or another same-host reverse proxy) overwrites `X-Forwarded-For` with `$remote_addr` rather than appending to client-supplied headers; default remains false elsewhere, and multi-hop external proxies must strip untrusted forwarded headers at the edge.

## Operator commands

Run remotely using `ssh my-vps`:

```sh
systemctl status csi --no-pager
journalctl -u csi -n 50 --no-pager
curl --fail https://apps.intlops.digital/CSI/api/health
readlink -f /opt/apps/csi/app
cat /etc/apps/csi/first-login.txt  # Display privately in your own terminal only.
```

Change the generated admin password through CSI's account menu after signing in. Service logs use the application's redacted structured logger; journald collects them. CSI does not expose the runtime port, database port, environment files, or PDF directory directly through Nginx.

### Feature-test account and operator settings template

The user requested one test account: `csi.tester` is an active administrator, created through the audited staff API and verified by sign-in plus administrator feature-endpoint checks. Its generated login details are in root-only `/etc/apps/csi/test-login.txt`; the Windows operator has an ignored, access-restricted local copy under `.local/vps-test-login.txt`. Never print or commit that file. Its contact email uses the reserved `example.invalid` domain and is not a delivery mailbox. Do not reset the account on subsequent checks.

Administrator access includes every permission, but deletion approval still requires a separate staff identity. Distributor creation needs the confirmed last distributor number; do not initialize the counter with a made-up test number. Real invitation/OTP testing also needs working bridge delivery.

The user also requested `CSI-VPS.env` on the Windows Desktop. This private settings overlay was created with three blank credential values (`IOD_BRIDGE_TOKEN`, `IOD_APP_CODE`, `IOD_APP_SECRET`), the confirmed bridge endpoint/options, requested IOD email, and existing filesystem storage as the default. The user filled it and authorized upload. It deliberately omits database credentials and the encryption key. Apply future user-authorized changes over SSH to protected CSI configuration, validate an allowlist of expected keys and provider access, back up and merge into the existing runtime environment, then restart only CSI and verify health. Never replace the whole runtime file with this overlay, commit the filled file, or treat filling it as evidence of successful mail delivery. Preserve existing files and their recorded drivers.

The initial merge validated all nine allowed settings and authenticated the three bridge credentials using read-only `GET /api/v1/files` scoped to `subDir=csi`, with no response metadata printed. There were no pending email jobs. A root-only configuration backup was saved under `/etc/apps/csi/config-backups`; the merge preserved the exact database DSN, encryption key, host/port, URL, and proxy settings. After restart, the live process values matched the overlay, both applications remained healthy, and browser checks confirmed test-account sign-in/out, staff APIs/exports, enabled email capability, and no development preview or disabled-mail banner. No email/upload write was attempted. The incoming secret copy was removed after success; the Desktop source remains private. This was an operational settings change, with no application-source or database-schema change.

For updates, back up the database, persistent files, and protected configuration/encryption key before migrations, and keep the previous release. A code rollback switches the app symlink to the prior verified release and restarts CSI. Do not roll back schema/data by deleting tables or resetting the database; migrations are forward-only. Backup retention, restore drills, off-host copies, capacity alerts, and company acceptance remain operational follow-ups, not verified capabilities.

## Mail and live-storage boundary

The user authorized using the Interview/EvalBench app's API bridge for CSI on 2026-12-11. Its confirmed service source is `/etc/apps/evalbench/app.env`. That file and its running process had empty bridge token/code/secret at inspection, so the user supplied the completed private Desktop overlay for CSI instead. Its credentials now pass an authenticated read-only bridge request; the public API definition includes CSI's upload, stream, and mail endpoints. The Interview application's settings were not changed. Do not substitute Interview login/session or code-runner secrets for bridge credentials. Authentication does not prove mailbox delivery or SMB synchronization.

Current settings are `EMAIL_DRIVER=iod` and `STORAGE_DRIVER=iod` (keeping `STORAGE_DIRECTORY=/opt/apps/csi/data/files` for existing `filesystem` PDFs). Live OTP delivery was confirmed on 2026-12-22, and live IOD upload/stream/delete passed on 2026-12-23. If mail must be disabled again, `EMAIL_DRIVER=disabled` blocks invitations/OTP creation and shows the staff notice. Secure mailbox verification is never replaced by an admin-visible production preview.

To enable company IOD later, map the authorized protected source settings `IOD_FILE_API_BASE_URL`, `IOD_FILE_API_BRIDGE_TOKEN`, `IOD_FILE_API_APP_CODE`, and `IOD_FILE_API_APP_SECRET` to CSI's `IOD_API_BASE_URL`, `IOD_BRIDGE_TOKEN`, `IOD_APP_CODE`, and `IOD_APP_SECRET` entirely on the host. Keep secrets out of the workspace and output. Validate the application-scoped bridge access before setting a driver to `iod`; restart only CSI. Preserve CSI's own database, encryption key, and folder prefix. Do not switch stored PDFs' driver or paths blindly when enabling an IOD storage adapter; old records retain their recorded driver and require their original data root for downloads. Confirm migration/reconciliation policy before relocating files. SMB retries remain provider-owned when IOD storage is used.
