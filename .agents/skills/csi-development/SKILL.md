---
name: csi-development
description: Implement CSI backend business workflows, distributor numbering, invitations, submission transactions, reports, deletion approvals, and database migrations. Use specialized project skills for UI, staff access, form/PDF definitions, or provider adapters.
metadata:
  app-version: "0.4.18"
---

# CSI backend workflows

Read [project status](../../../docs/project-status.md) and use the update workflow in [AGENTS.md](../../../AGENTS.md). Own domain services, Fastify routes, SQL, and transactional audits; keep presentation and provider payloads outside this layer.

## Domain decisions

- Keep internal distributor UUIDs separate from business numbers. An administrator initializes or advances numbering from the existing app's supplied last number, and only an administrator may supply a specific number when creating a distributor; reject a decrease under the same lock used for allocation. Allocate, reserve, and save under the counter lock in one transaction; failures roll back allocation. Keep at least three digits (`007`, `1000`), immutable assignments, and permanent reservations after deletion. Never guess the real starting number or introduce master-data synchronization without a requirement.
- Invitations require an active distributor and pre-verified PIC email, emitting token fragments (`/CSI/invite#<token>`) while keeping `/CSI/invite/<token>` fallback support. Replacement, contact changes, deactivation, or archive revoke unused invitations; reactivation cannot restore them. Expiry options are 1/3/7/14/30 days, default 7; store UTC and show Jakarta time.
- OTPs target the stored PIC mailbox, expire after 10 minutes, allow five attempts, and become invalid on resend. Reopening a link keeps the same browser's session and leaves other devices awaiting verification (at most five per invitation). A verified session lasts `VERIFIED_SESSION_HOURS`, never past the invitation. Only a verified session may see the receipt of a used invitation. Mailbox verification is not an independent second factor. Protect invitation credentials at rest and exclude them from logs.
- Accept one immutable CSI version, consume its invitation, and enqueue durable processing in one transaction. Lock and recheck eligibility; enforce uniqueness in SQL. A later PDF/email failure must leave the accepted CSI and consumed invitation intact.
- Shipment-template submissions also insert immutable typed `csi_shipment_details` in that transaction. Snapshot optional Regional Manager and Analyst name/email pairs at acceptance without changing PIC verification. Legacy sample records have no fabricated detail row. The invitation's stored form version chooses validation and the saved snapshot; upgrade valid unused links without changing tokens or verification sessions, and leave accepted submissions untouched.
- Overview metrics and destination filters must describe the same records. Preserve query filters on reload and exports. Include active distributors without CSI; active status and review recency differ. An unset review interval cannot imply current/overdue.
- Permanent deletion requires different requester/approver identities plus explicit execution confirmation, deleting stored files outside open DB transactions. Role settings cannot weaken the two-person minimum. An approved request can be cancelled; execution first records `failed`/`DELETE_INCOMPLETE`, after which it can only be completed. Default deletion is soft; uncertain PDF work blocks hard deletion until reconciled.

## Verification

Use forward, parameterized migrations; never rewrite applied migrations. Write audits within the business transaction using the shared writer. Run `test:db` for authorization, lifecycle, replay/concurrency, history, and SQL changes; it uses disposable schemas, not a reset of the development database. Follow root versioning/check requirements.

Example: a storage outage after acceptance creates recoverable processing work; it must never reopen the invitation or ask the customer to submit again.
