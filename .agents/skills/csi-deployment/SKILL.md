---
name: csi-deployment
description: Deploy or operate CSI on the authorized Ubuntu VPS, including isolated Node releases, systemd, private filesystem storage, PostgreSQL roles, Nginx routing, verification, backups, and rollback. Does not authorize changing unrelated hosted services or sending test emails.
metadata:
  app-version: "0.4.15"
---

# CSI VPS deployment

Read [VPS operations](../../../docs/vps-deployment.md) and current project status before touching the host. Use the root update/version workflow for source/config changes. Preserve the existing EvalBench site, system Node, databases, and certificates. The user explicitly approved adding `/CSI/` to the existing HTTPS site on 2026-12-11. That approval covers this CSI route and service; it does not expand to unrelated proxy routes or company infrastructure.

- Use the saved `my-vps` SSH alias and strict host-key checks. Inspect current listeners, release links, service state, and protected config existence first. Never print secrets or dump full environment files.
- Build/test in a versioned release with verified Node 24 selected by CSI's runtime link; shared Node is also used by another app. Preserve the host's current runtime installation and resolve the link before verification. Keep code under `/opt/apps/csi/releases`, the managed app link separate, persistent files under `/opt/apps/csi/data/files`, and secrets under `/etc/apps/csi`.
- Runtime PostgreSQL role `csi` must not own schema migrations or have superuser/role/database-creation privileges. Use `csi_owner` only for production migrations. Database tests use `csi_verify` under its isolated `csi_verify_owner` role with disposable schemas. The installer builds and tests as the unprivileged `csi-deploy` account, freezes the release, then migrates as `csi-migrate`, which never runs build code. Neither is root or the `csi` service account, and root must not write into the tree while `csi-deploy` owns it; never reset a database or copy Windows development credentials/data into the VPS.
- Production `filesystem` storage requires an explicit absolute root. `EMAIL_DRIVER=disabled` is an intentional limited mode: no mail previews or invitation/OTP creation. Do not pretend mailbox verification works before real delivery is configured; no test emails without user authorization.
- Preserve `/CSI/` on the HTTPS proxy. Trust only loopback, overwrite client-supplied forwarded headers, and disable URI access logs for invitation routes. Keep backend/database listeners on loopback. Test Nginx config before a graceful reload and check the existing site afterward.
- Verify Linux unit/governance/build/database checks, service-account filesystem access, HTTPS assets/deep links, secure cookies, authenticated endpoints, and health before claiming deployment success. Record the release/version/fingerprint, actual URL, limitations, and private credential retrieval path. A hostname's presence does not imply mail is configured or production acceptance is complete.

Example: after an app release switch, restart only CSI and check health. If it fails, restore the prior app link and service; do not undo schema migrations or remove persistent data blindly. Keep substantial deployment detail in the reference instead of adding chronological notes here.
