---
name: csi-integrations
description: Change CSI email delivery, local/filesystem/IOD storage adapters, durable outbox processing, retries, or remote reconciliation. Form definitions and PDF layout belong to csi-forms.
metadata:
  app-version: "0.4.18"
---

# CSI email and storage integrations

Read the affected storage/email sections of [integration decisions](../../../docs/integrations.md) for contracts, pending provider behavior, and recovery policy. Check [project status](../../../docs/project-status.md) and follow the root update workflow. Own transport adapters and durable processing, not form content or submission acceptance rules.

- Keep provider payloads/failures outside domain/browser code and credentials server-side. Maintain usable local adapters until live company contracts are confirmed; production refuses local delivery/storage.
- The authorized VPS may use explicit production `filesystem` storage with an absolute private root; its deterministic write/recovery/delete behavior matches local files, with `not_applicable` SMB status. `EMAIL_DRIVER=disabled` intentionally blocks invitations/OTP generation and creates no mail previews. Never use that state to claim the complete customer flow is operational.
- Validate confirmed contracts instead of guessing response fields. Test temporary local storage and HTTP fakes; use live services only when configured and authorized.
- Keep accepted submissions independent of PDF/email processing. Preserve durable job states through failure/restart. Unknown write outcomes are uncertain and require investigation/reconciliation before another upload/send.
- Downloads require staff authorization and a CSI-to-file relationship; file ID possession is insufficient. Scope paths to server-owned roots and sanitize names. Preserve the 10 MB document limit.
- Nested per-distributor upload folders and `success: true` with `data.fileId` are confirmed. Persist only a validated returned UUID and keep credentials server-side. Once the API accepts an upload and returns `data.fileId`, CSI treats storage as complete; SMB sync is outside CSI's scope. Pre-connect unreachable failures (`IOD_UNREACHABLE`) retry automatically up to five attempts; post-send timeouts, resets, 5xx, and malformed responses remain uncertain (`IOD_OUTCOME_UNKNOWN`) and are not auto-retried. Mail timeout is 60 s; file upload/stream timeout is 30 s. Remote deletion needs `success: true` or a 404 before CSI removes its records.
- Encrypt queued mail with the configured application key, preserve the key across restarts, and clear completed/cancelled payloads. Mail previews contain credentials and belong only in ignored restricted development storage.
- Keep manual invitation delivery and the stored verified PIC mailbox. Exclude invitation URLs, OTPs, payloads, and raw provider errors from logs/audits.
- Local retries use deterministic submission paths. Remote PDF reconciliation requires its recorded SHA-256; unresolved uncertain jobs cannot be blindly repeated: staff resolve them explicitly (`/jobs/:id/resolve`) after checking the outcome. An accepted remote write that CSI failed to record is uncertain, never failed. See the reference for timing and retry policy.

Update the reference when provider uncertainty is resolved; do not copy API manuals into this skill. Example: after the API returns a valid file ID, an SMB outage is handled by its scheduler; CSI retains that ID and does not upload another copy. A timeout before receiving the ID instead needs reconciliation.
