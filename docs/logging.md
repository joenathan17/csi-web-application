# Logging and audit rules

## Three records with separate purposes

| Record | Purpose | Storage |
| --- | --- | --- |
| Git history and changelog | Source versions and human-readable changes | Git and `CHANGELOG.md` |
| Structured operational logs | Request outcomes, errors, jobs, and support correlation | JSON lines from the shared logger; deployment collects/rotates them |
| Business audit events | Actor, action, target, time, and safe outcome for business changes | PostgreSQL `audit_events`, written in the business transaction |

## Operational logs

Use `createApplicationLogger` from `src/server/logging.ts` when wiring Fastify and workers. It emits UTC timestamps, application version, and safe structured fields. Its request serializer records the route pattern, method, and correlation ID, never the raw URL, headers, or body. Error serialization records bounded categories/codes rather than raw messages, SQL, stacks, or provider responses.

Use constant messages and safe fields: `logger.info({ event: 'pdf.upload.completed', submissionId, requestId }, 'PDF processing completed')`. Do not interpolate user input or errors into message strings. Redaction is a defense for known structured fields, not a way to sanitize arbitrary text.

Exclude passwords/hashes, session cookies, authorization headers, invitation tokens/full URLs, OTPs, API credentials, CSI answer bodies, and unnecessary PIC details. Use a non-sensitive record/correlation ID to trace a submission through save, PDF, and upload.

Logs currently go to standard output. File retention, collection, access, and rotation are deployment responsibilities; do not claim they are configured. Local PostgreSQL's own diagnostic log is separate under ignored `.local/postgres.log`.

## Audit events

Apply version-controlled SQL migrations with `npm.cmd run db:migrate`. `recordAudit` in `src/server/audit.ts` requires a transaction client: write the event before committing the same business operation, so a rollback removes both. Future routes must not send audit writes through an independent pool query.

The initial table stores event ID, UTC timestamp, actor kind/opaque ID, action, entity type/opaque ID, request ID, and a strictly validated context. Do not store PIC email, free-form CSI bodies, credentials, or entire HTTP/provider payloads in context. The audit helper rejects unknown context keys and returns the event reference. Extend its explicit context schema when an implemented business requirement needs more safe metadata.

Business audit events are append-only through application code. The initial table has no entity foreign keys because those domain tables do not yet exist; add appropriate relationships or documented deletion-safe identifiers as the domain is implemented. Database-owner access is not an immutable audit boundary. Retention, approved deletion, backup retention, and access policies must follow the SRS as those workflows arrive.

## Verification

`npm.cmd test` checks actual logger output and transaction-safe audit parameterization. `npm.cmd run test:db` verifies migration state and audit transaction/savepoint behavior against the configured local database. Tests use generated records and roll back their changes.
