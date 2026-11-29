# CSI integration decisions

Read this only for form, PDF, email, or storage work. The SRS remains the full business baseline.

## Sample form and PDF

The user authorized a sample form until the approved template arrives. Form configuration and PDF mapping must have explicit versions. Store the accepted form version and answer snapshot with each CSI version; keep typed reportable values separately. Never migrate old answers merely to match a new label/layout.

PDFKit is installed. Each generated PDF is limited to 10 MB. Plan for international text/font coverage when the real fields and translations are supplied. Do not claim a final PDF template or translation before approval.

## Storage

The initial development adapter will use `.local/files`, with opaque identifiers and authenticated server-side downloads. No file adapter is implemented yet. Production will use the IOD API Bridge, configured using server-side environment settings from `.env.example`.

Documented upload: `POST /api/v1/files/upload`, multipart `file`, optional `subDir`, headers `X-Bridge-Token`, `X-App-Code`, `X-App-Secret`. Provider maximum is 50 MB; the application's limit remains 10 MB. Downloads use `GET /api/v1/files/stream/{fileId}` and require application ownership plus the application's own staff authorization.

Pending provider details: nested `subDir` support/format; returned file-ID fields; idempotency; existence reconciliation; retryable failures; automatic/manual SMB sync and status visibility. Do not invent these contracts. Keep upload and SMB sync states separate, and retain a durable job before invoking external work. An ambiguous result must not cause an unconditional repeat upload.

Proposed folder format is `csi/<immutable-distributor-id>-<sanitized-name>/`; do not assume the remote provider accepts it until confirmed.

## Email

The initial development adapter will write private previews under `.local/mail`. No email adapter is implemented yet. Local previews contain invitation/code secrets and must remain outside Git and operational logs.

Documented send endpoint: `POST /api/v1/mail/send` with recipient, subject, HTML/plain-text body, and the three bridge/app credential headers. Exact request/response DTOs must be verified against the provider documentation when implementing the adapter. Pending details are delivery-status semantics, retry timing, duplicate-send handling, and whether provider audit logs expose bodies/secrets.

## Configuration and isolation

Keep the public base URL configurable and preserve `/CSI/`. Missing production credentials must produce a clear support-visible failure; never silently deliver real production mail into a local preview. Use timeout bounds, correlation IDs, safe error codes, and HTTP fakes for adapter tests. Do not put tokens, OTPs, full URLs, bodies, or raw provider errors in operational logs.
