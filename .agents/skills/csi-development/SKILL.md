---
name: csi-development
description: Build or update the CSI Logistics application, including staff access, distributors, invitations, versioned submissions, reports, approvals, and database changes.
metadata:
  app-version: "0.2.6"
---

# CSI development

Read [project status](../../../docs/project-status.md) before selecting an implementation approach; scaffolding is not a working feature. Use the root [AGENTS.md](../../../AGENTS.md) update workflow and the SRS for detailed requirements.

## Implementation direction

- TypeScript, React/Vite, Fastify, and PostgreSQL. Separate presentation, application services, domain rules, and integration adapters as features are implemented. Keep browser bundles free of server secrets and database code.
- Use the shared [ReflowTable](../../../src/client/ReflowTable.tsx) for staff data tables. Its column headers supply narrow-layout labels and accessible cell associations. Keep all values and actions available as cards when space shrinks, including browser zoom; wrap long values rather than hiding columns or requiring horizontal scrolling. Check both wide tables and 320 CSS pixel reflow with real browser fixtures.
- Staff sign in with a unique username and password against active database accounts. Normalize usernames to lowercase after trimming; use the shared 3–32 character validation for APIs and provisioning. Email remains contact information and is not a login fallback. Administrator username/access changes invalidate the account's sessions. Preserve account IDs, password hashes, role assignments, and audit history when migrating login identifiers; resolve existing username collisions deterministically. Use the shared 8-128 character password bounds for new accounts and password changes in the UI, APIs, and provisioning CLI. Keep password-hash verification, opaque server-side sessions, and least-privilege roles. No external identity provider is required initially; MFA is deferred.
- Keep the generated internal UUID separate from the distributor business number. CSI creates distributors before the existing app: an administrator initializes numbering once from that app's last number, and CSI allocates the next number on creation. Codes use at least three digits (`007`, then eventually `1000`). Preserve assigned codes, reserve numbers after hard deletion, and allocate/reserve/save in one transaction under the counter lock. Failed creation rolls back allocation. Do not initialize a real counter with a guessed value or add master-data synchronization without a confirmed requirement.
- The sample CSI form is provisional. Keep field definitions and PDF mapping replaceable and versioned. Preserve the submitted schema/version with each snapshot; replacing the form must not reinterpret old answers.
- Keep local development adapters usable while company email/storage behavior remains unconfirmed. Consult `csi-integrations` for those changes.

## Business invariants to preserve

- Only active distributors with a pre-verified PIC email can receive invitations. Replacement or deactivation revokes an unused invitation. Reactivation does not restore it.
- Expiry options are 1, 3, 7, 14, or 30 days, default 7. Store UTC; show staff expiry in Jakarta time. Protect invitation secrets at rest.
- OTPs go to the stored PIC address, expire in 10 minutes, permit five attempts, and are invalidated on resend. Mailbox verification is not an independent second factor.
- Commit one immutable CSI version and consume its invitation in one transaction. Lock/check eligibility within that transaction and enforce uniqueness in the database. Test replay and concurrent submissions.
- PDF work is durable and independent of submission acceptance. A timeout must leave the CSI accepted and its link consumed.
- Overview metric links must open lists filtered to the same records counted; preserve filters across direct navigation/reload and apply report filters to exports. Reports include active distributors without CSI. Active status and review recency are separate. An unset review interval must not label CSI current or overdue.
- Hard deletion requires different requester and approver identities; settings cannot weaken the two-person minimum. Default deletion is soft.

## Examples that change implementation decisions

If upload fails after a valid CSI save, return the saved reference and record pending/failed PDF work. Do not roll back the accepted CSI or ask the PIC to resubmit.

When the approved template replaces the sample, introduce a new form version and mapping. Preserve earlier answers and PDFs; do not rename historic keys in place.

## Verification and maintenance

Use parameterized queries and forward migrations; never edit a migration already applied to a database. Audit business mutations in the same transaction through the shared audit writer. `test:db` uses disposable schemas for permission, lifecycle, concurrency, and history checks; `test:browser` starts its own isolated app/database fixture and checks real desktop/mobile flows. Neither resets the development database. Build the UI before browser checks. Do not log test credentials or provider payloads.

The version badge opens release history rendered from the root changelog, bundled at build time. Keep release notes in that single source and rebuild after version synchronization; do not maintain a duplicate UI history. Keep the badge available beside CSI on desktop, mobile, login, and public form branding.

Review this skill on each app update. Add only reusable decisions demonstrated by the change; update existing guidance instead of accumulating chronological notes. Use the version/review synchronization command from root instructions before finishing.
