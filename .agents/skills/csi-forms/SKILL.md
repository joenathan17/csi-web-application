---
name: csi-forms
description: Change CSI form versions, field definitions, answer validation/mapping, template translations, or PDF content/layout while preserving historical snapshots. Does not own email delivery or file transport.
metadata:
  app-version: "0.4.0"
---

# CSI forms and PDF content

Read [template mapping](../../../docs/csi-template.md) for fields, source rows, requiredness, identity mapping, and PDF behavior; use [shared form definitions](../../../src/shared/form.ts) and [project status](../../../docs/project-status.md). Follow the root update workflow.

- The active template is `csi-excel-1`, based on the supplied Customer Shipment Instruction workbook. Preserve all fifteen sections and its exact commercial/document choices. Additional translations remain pending. Keep `sample-1` available for existing invitations and PDFs; select validation/snapshot by the invitation's server-stored version, never a client-provided version. Introduce a new explicit version for future schema/PDF mapping changes.
- Persist accepted schema/version and answers with each immutable CSI snapshot; retain typed reportable values separately. Never rename old keys or reinterpret old answers to match a new template.
- Save new typed shipment details in the same acceptance transaction. Keep bill-to/consignee/notify/document-recipient identities separate from verified PIC metadata. T/T has typed integer days; L/C has null days. Reset confirmation, remove unsupported old keys during prefill, and namespace export answer columns by stored form version. Blank-template requiredness is an app policy documented in the reference, not a rule claimed from the workbook.
- Render PDF content from the stored definition and snapshot, not today's form. Preserve existing generated documents and submission references.
- Produce valid PDFs no larger than 10 MB. Check configured font coverage and layout for real international text. `PDF_FONT_PATH` selects an installed font; the default Windows font is used when available.
- Content rendering stays separate from file transport and durable delivery. Use the integrations skill only when changing those adapters/jobs; use the backend skill when changing atomic acceptance.

Test schema validation and old/new snapshot rendering with synthetic data; visually inspect affected PDFs and exercise public form behavior when fields change. Keep real CSI bodies and verification credentials out of fixtures/log output.

Example: replacing the sample shipping address layout adds a new template version; rendering a previous submission still uses its original labels and values.
