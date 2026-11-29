# Project status

## Working application

- The SRS records database-backed staff login and the agreed production `/CSI/` URL. Infrastructure configuration is outside this project's scope.
- Project-local Node.js, npm, PostgreSQL, application libraries, and test tooling are installed. The local database uses a dedicated non-superuser application role.
- Git repository setup, semantic application versions, a changelog, a clickable version badge beside CSI with release history grouped by version/date, project agent instructions, and two focused skills support future development.
- Staff username/password login with case-insensitive unique usernames, scrypt hashes, opaque HttpOnly sessions, CSRF checks, and server-side admin/logistics/approver/viewer permissions. Administrators create accounts and change usernames/access; staff can change their own password. New passwords accept 8-128 characters consistently in the UI, API, and provisioning CLI. Changing a username/access or disabling an account invalidates its sessions. Email is retained as contact information. Existing accounts migrate from email prefixes without changing IDs, password hashes, roles, active status, or existing sessions; collision suffixes keep usernames unique.
- Responsive staff workspace with searchable/paginated distributors, profile editing, verified PIC contacts, activation/deactivation reasons, and archive/restore. Staff tables reflow into labeled cards when their available width shrinks, including narrow browsers and browser zoom; values, actions, and accessible header associations are preserved. Overview cards link to matching filtered lists: active distributors, distributors with CSI, active distributors awaiting CSI, and failed/uncertain processing jobs. CSI presence filters also apply to CSV/Excel exports. Four optional DEMO records use reserved example addresses.
- CSI creates distributors before the existing app and can assign the next business number from that app's last number. An administrator initializes the counter once in Settings; new staff-created records then receive a number automatically. Codes preserve at least three digits (`008`, `999`, `1000`), stay unchanged, and are never reused after deletion. Counter allocation and distributor creation are atomic. Internal UUIDs remain separate. Existing numeric records are reserved by migration, and supported API imports move an initialized counter forward when needed. Master-data synchronization is not implemented.
- Default email or manual single-use invitations, configurable expiry, replacement/revocation, mailbox verification with expiring single-use codes and attempt limits, and a public sample form. Contact changes invalidate unused invitations. Reactivation does not restore links.
- Atomic submission acceptance and invitation consumption, immutable form/answer snapshots, versioned history and latest-profile updates, and a receipt independent of PDF processing.
- Durable encrypted email/PDF outbox, local private mail previews and scoped PDF files, authenticated downloads, retry controls, interrupted-job recovery, safe error states, and remote PDF hash reconciliation. Uncertain external writes are not blindly repeated.
- Active-distributor and history reports, CSV/Excel downloads, review interval settings, fixed two-person deletion approval with eligible-role settings, and separately confirmed execution. Business audits and structured operational logs exclude credentials and CSI bodies.
- IOD email/upload/stream/delete adapters are implemented and covered by HTTP fakes. Live company delivery and storage have not been exercised.

## Remaining dependencies and acceptance work

- The real distributor numbering counter is uninitialized until the user supplies the last number from the existing app. Carry each CSI-assigned number into that app; independent number allocation there requires coordination outside the current integration.

- Replace the provisional `sample-1` form/PDF with the approved template and required translations, keeping earlier snapshots intact. The initial UI is English; international font coverage needs checking against the real template.
- Supply company API credentials and confirm upload file-ID response path, nested folders, idempotency/reconciliation, retry/delivery semantics, and SMB sync visibility. Upload success is not SMB confirmation. Uncertain emails require provider investigation; the app does not automatically resend them.
- Generalized configurable approval actions are deferred; permanent distributor deletion is the implemented action, with two separate identities always required. Backup-copy deletion follows external retention policy.
- Configure production environment, service/process management, backup/restore monitoring, incident ownership and alert channels. Routing, firewall, reverse proxy, and certificates are handled outside this project.
- Production sizing/load testing, cross-browser acceptance, full ASVS verification, and WCAG 2.2 AA review remain open. Password recovery/reset by an administrator is not implemented; staff can change their own password.

The approved CSI template and company API behavior details remain pending. Use a versioned sample form and local adapters first, as authorized by the user. Preserve these extension boundaries when the real template or API confirmations arrive.

## Verification boundary

Unit/adapter/governance checks, isolated PostgreSQL application regression tests, and browser-flow checks are available. Database tests create disposable schemas and never reset the development database. See the development workflow for commands. Passing development checks does not establish production readiness or security/accessibility certification.
