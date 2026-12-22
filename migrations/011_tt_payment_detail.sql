ALTER TABLE csi_shipment_details
  ADD COLUMN payment_detail text,
  DROP CONSTRAINT csi_shipment_details_check,
  ADD CONSTRAINT csi_shipment_payment_schedule_check CHECK (
    (payment_term = 'L/C' AND payment_days IS NULL AND payment_detail IS NULL)
    OR (payment_term = 'T/T' AND (
      (payment_days IS NOT NULL AND payment_days BETWEEN 0 AND 3650 AND payment_detail IS NULL)
      OR (payment_days IS NULL AND payment_detail IS NOT NULL AND length(trim(payment_detail)) BETWEEN 1 AND 2000)
    ))
  );

-- Upgrade only usable, unsubmitted invitations; keep tokens and verification sessions intact.
UPDATE invitations AS invitation
SET form_version = 'csi-excel-5'
FROM distributors AS distributor
WHERE distributor.id = invitation.distributor_id
  AND distributor.status = 'active'
  AND distributor.deleted_at IS NULL
  AND invitation.state = 'active'
  AND invitation.used_at IS NULL
  AND invitation.expires_at > now()
  AND invitation.form_version IN ('sample-1', 'csi-excel-1', 'csi-excel-2', 'csi-excel-3', 'csi-excel-4')
  AND NOT EXISTS (SELECT 1 FROM csi_submissions WHERE invitation_id = invitation.id);
