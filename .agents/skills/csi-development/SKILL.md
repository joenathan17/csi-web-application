---
name: csi-development
description: Build or update the CSI Logistics application, including staff access, distributors, invitations, versioned submissions, reports, approvals, and database changes.
metadata:
  app-version: "0.1.0"
---

# CSI development

Read [project status](../../../docs/project-status.md) before selecting an implementation approach; scaffolding is not a working feature. Use the root [AGENTS.md](../../../AGENTS.md) update workflow and the SRS for detailed requirements.

## Implementation direction

- TypeScript, React/Vite, Fastify, and PostgreSQL. Separate presentation, application services, domain rules, and integration adapters as features are implemented. Keep browser bundles free of server secrets and database code.
- Staff use active database accounts, password-hash verification, server-side sessions, and least-privilege roles. No external identity provider is required initially; MFA is deferred.
- The sample CSI form is provisional. Keep field definitions and PDF mapping replaceable and versioned. Preserve the submitted schema/version with each snapshot; replacing the form must not reinterpret old answers.
- Keep local development adapters usable while company email/storage behavior remains unconfirmed. Consult `csi-integrations` for those changes.

## Business invariants to preserve

- Only active distributors with a pre-verified PIC email can receive invitations. Replacement or deactivation revokes an unused invitation. Reactivation does not restore it.
- Expiry options are 1, 3, 7, 14, or 30 days, default 7. Store UTC; show staff expiry in Jakarta time. Protect invitation secrets at rest.
- OTPs go to the stored PIC address, expire in 10 minutes, permit five attempts, and are invalidated on resend. Mailbox verification is not an independent second factor.
- Commit one immutable CSI version and consume its invitation in one transaction. Lock/check eligibility within that transaction and enforce uniqueness in the database. Test replay and concurrent submissions.
- PDF work is durable and independent of submission acceptance. A timeout must leave the CSI accepted and its link consumed.
- Reports include active distributors without CSI. Active status and review recency are separate. An unset review interval must not label CSI current or overdue.
- Hard deletion requires different requester and approver identities; settings cannot weaken the two-person minimum. Default deletion is soft.

## Examples that change implementation decisions

If upload fails after a valid CSI save, return the saved reference and record pending/failed PDF work. Do not roll back the accepted CSI or ask the PIC to resubmit.

When the approved template replaces the sample, introduce a new form version and mapping. Preserve earlier answers and PDFs; do not rename historic keys in place.

## Verification and maintenance

Use parameterized queries and forward migrations; never edit a migration already applied to a database. Audit business mutations in the same transaction through the shared audit writer. Test permission boundaries, lifecycle transitions, and transaction behavior at the service/API boundary as those features arrive.

Review this skill on each app update. Add only reusable decisions demonstrated by the change; update existing guidance instead of accumulating chronological notes. Use the version/review synchronization command from root instructions before finishing.
