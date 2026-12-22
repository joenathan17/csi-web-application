-- Upgrade only usable, unsubmitted invitations; keep tokens and verification sessions intact.
UPDATE invitations AS invitation
SET form_version = 'csi-excel-4'
FROM distributors AS distributor
WHERE distributor.id = invitation.distributor_id
  AND distributor.status = 'active'
  AND distributor.deleted_at IS NULL
  AND invitation.state = 'active'
  AND invitation.used_at IS NULL
  AND invitation.expires_at > now()
  AND invitation.form_version IN ('sample-1', 'csi-excel-1', 'csi-excel-2', 'csi-excel-3')
  AND NOT EXISTS (SELECT 1 FROM csi_submissions WHERE invitation_id = invitation.id);
