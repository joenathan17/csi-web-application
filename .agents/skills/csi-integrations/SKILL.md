---
name: csi-integrations
description: Change CSI sample-form definitions, PDF rendering, or local and IOD email/file-storage adapters while preserving historical submissions and recoverable processing.
metadata:
  app-version: "0.2.6"
---

# CSI forms and integrations

Read [integration decisions](../../../docs/integrations.md) for contracts, pending provider behavior, and sample-template replacement. Check [project status](../../../docs/project-status.md) to see which adapters actually exist.

## Workflow

1. Identify the adapter or form-version boundary affected. Keep provider-specific payloads and failures outside domain and browser code.
2. Implement the local path and configured remote path where credentials/contracts permit. Validate the documented contract rather than guessing a response field.
3. Preserve durable job state and the accepted CSI reference through failure/retry. A timeout with an unknown upload outcome needs reconciliation before another upload.
4. Test with temporary local storage and HTTP fakes. Test live services only when configured and authorized. Never put real invitations or OTPs in fixtures or tool output.
5. Update the integration reference when a provider uncertainty is resolved. Review both project skills and agent instructions and synchronize their versions using the root workflow.

## Boundaries

- API credentials stay server-side. Downloads require staff authorization and a CSI-to-file relationship; possession of a file ID is not authorization.
- Generated PDFs must be valid PDFs and at most 10 MB. Sanitize names and scope paths to a server-owned storage root. Path traversal or distributor-supplied paths must never control storage destinations.
- Record upload status separately from SMB synchronization. Do not label an upload as SMB-synced without provider evidence.
- Default invitations and codes to the pre-verified PIC mailbox. Keep manual invitation delivery available, and keep secrets out of request logs and audits.
- Local email preview contains credentials by design and belongs only in ignored, access-restricted development storage. It is not an operational log or production delivery mechanism.
- Encrypt pending email payloads with the configured application key; retain that key across restarts and clear completed/cancelled payloads. Preserve unknown remote outcomes as uncertain; a remote PDF can be reconciled only against its recorded content hash. Local retries use deterministic submission paths. See the integration reference for recovery and retry policy.

Example: when nested `subDir` support is confirmed, update the storage adapter's path policy and contract test; do not change the CSI submission transaction. When email duplicate handling is clarified, update the email retry policy rather than adding retries to a request handler.

Keep this skill focused on integration decisions. Extend its reference for substantial provider details; remove superseded pending items and avoid copying complete API manuals.
