# CSI application agent instructions

<!-- app-version: 0.4.18 -->

## Context

Read [project status](docs/project-status.md) first; distinguish working features from planned features. The [SRS](CSI_Web_Application_SRS_Draft_0.2.md) is the requirements baseline. Staff authenticate with database usernames and passwords. Production uses Windows Server, a separate PostgreSQL database, and the public application URL `https://www.indofoodinternational.com/CSI/`. Infrastructure, routing, firewall configuration, and certificates are managed outside this project.

The user also authorized a separate Ubuntu VPS deployment; follow [VPS operations](docs/vps-deployment.md) for that host and preserve unrelated services. Its configuration does not change the company entry point.

## Skills

- Use [csi-development](.agents/skills/csi-development/SKILL.md) for backend business workflows, database transactions, reports, and approvals.
- Use [csi-access](.agents/skills/csi-access/SKILL.md) for staff authentication, sessions, permissions, and account provisioning.
- Use [csi-ui](.agents/skills/csi-ui/SKILL.md) for layouts, reflow tables, dialogs, loading feedback, navigation, and motion.
- Use [csi-forms](.agents/skills/csi-forms/SKILL.md) for versioned fields, answer mapping, templates, and PDF content.
- Use [csi-integrations](.agents/skills/csi-integrations/SKILL.md) for email/storage adapters, outbox processing, retries, and reconciliation. Read only relevant linked reference sections.
- Use [csi-deployment](.agents/skills/csi-deployment/SKILL.md) for authorized VPS releases, service/storage/database isolation, routing, verification, and rollback.

## Every application update

1. Inspect Git status and preserve existing work. Read the relevant skill before editing.
2. Implement the change and run checks appropriate to its behavior. Add regression coverage for security, transaction, retry, or data-history changes.
3. Review this file and registered skills against the new behavior; inspect affected skill bodies and check routing/descriptions for the rest. Update guidance when needed; remove obsolete instructions. Update project status when capabilities or limitations change.
4. Run `npm.cmd run project:update -- --bump patch --summary "Describe the behavior change" --reviewed` (use minor/major for larger changes). It synchronizes package/lock versions, the changelog, this file's review marker, skill review markers, and the `.agent` source fingerprint. Review markers record review when guidance remains accurate; do not add filler instructions.
5. Run `npm.cmd run check` and any required database/integration checks. Inspect the diff and report actual results and remaining limitations.

Documentation-only corrections do not need a version bump. Source/configuration changes do. Git's pre-commit hook checks the staged snapshot, including version increases after source changes. It does not perform semantic review or prove tests passed. Never bypass it to hide stale guidance. Commit only when requested or explicitly included in the task; do not publish to a remote without authorization.

## Project constraints

- Keep staff authorization server-side and use secure password hashes and opaque sessions. Invitation tokens and verification codes are limited credentials; exclude them from logs.
- Save an immutable CSI version and consume its invitation atomically. PDF/email/storage failures cannot undo an accepted submission or reopen its invitation.
- Keep reportable fields typed and preserve versioned form snapshots. Use version-controlled migrations and parameterized SQL.
- Preserve the `/CSI/` base path across assets, routes, redirects, and generated invitations.
- Use the shared structured logger and transaction-bound audit writer; see [logging rules](docs/logging.md). Never log passwords/hashes, invitation URLs, OTPs, API credentials, session cookies, or CSI bodies.
- Keep secrets, database files, local mail/PDFs, downloaded tools, and operational logs out of Git. Never reset or recreate the local database as routine cleanup.

## Efficient maintenance

Keep this entrypoint short. Skills describe only project-specific decisions and workflows. Keep substantial conditional details in linked references, reuse existing sections, and document implemented behavior rather than speculative features. New skill folders need a precise trigger and registration in `.agent`; split a skill only when separate tasks justify it. Do not copy the SRS or dependency documentation into skills.

Activate tools as described in [README](README.md). See [development workflow](docs/development.md) for checks, versioning, and repository setup.
