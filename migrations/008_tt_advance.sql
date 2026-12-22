ALTER TABLE csi_shipment_details
  ADD COLUMN tt_advance_percentage numeric,
  ADD CHECK (tt_advance_percentage IS NULL OR
    (payment_term = 'T/T' AND tt_advance_percentage BETWEEN 0.01 AND 100
     AND tt_advance_percentage = round(tt_advance_percentage, 2)));

-- Preserve links and existing verification sessions for eligible invitations.
UPDATE invitations AS invitation
SET form_version = 'csi-excel-3'
FROM distributors AS distributor
WHERE distributor.id = invitation.distributor_id
  AND distributor.status = 'active'
  AND distributor.deleted_at IS NULL
  AND invitation.state = 'active'
  AND invitation.used_at IS NULL
  AND invitation.expires_at > now()
  AND invitation.form_version IN ('sample-1', 'csi-excel-1', 'csi-excel-2')
  AND NOT EXISTS (SELECT 1 FROM csi_submissions WHERE invitation_id = invitation.id);
