-- Forward-only indexes matching dashboard, list, detail, recovery, and cascade queries.
CREATE INDEX IF NOT EXISTS csi_submissions_submitted_at_idx
  ON csi_submissions (submitted_at DESC);

CREATE INDEX IF NOT EXISTS audit_events_occurred_at_idx
  ON audit_events (occurred_at DESC);

CREATE INDEX IF NOT EXISTS outbox_jobs_created_at_idx
  ON outbox_jobs (created_at DESC);

CREATE INDEX IF NOT EXISTS outbox_jobs_attention_idx
  ON outbox_jobs (created_at DESC)
  WHERE status IN ('failed', 'uncertain');

CREATE INDEX IF NOT EXISTS outbox_jobs_processing_idx
  ON outbox_jobs (started_at)
  WHERE status = 'processing';

CREATE INDEX IF NOT EXISTS outbox_jobs_distributor_idx
  ON outbox_jobs (distributor_id)
  WHERE distributor_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS invitations_distributor_created_idx
  ON invitations (distributor_id, created_at DESC);

CREATE INDEX IF NOT EXISTS distributor_change_reasons_dist_created_idx
  ON distributor_change_reasons (distributor_id, created_at DESC);

CREATE INDEX IF NOT EXISTS deletion_requests_requested_at_idx
  ON deletion_requests (requested_at DESC);

CREATE INDEX IF NOT EXISTS public_sessions_expires_at_idx
  ON public_sessions (expires_at);

CREATE INDEX IF NOT EXISTS public_sessions_invitation_idx
  ON public_sessions (invitation_id);

CREATE INDEX IF NOT EXISTS distributors_active_name_idx
  ON distributors (lower(name))
  WHERE deleted_at IS NULL;
