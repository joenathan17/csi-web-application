CREATE TABLE staff_users (
  id uuid PRIMARY KEY,
  email text NOT NULL UNIQUE CHECK (email = lower(email)),
  display_name text NOT NULL,
  password_hash text NOT NULL,
  role text NOT NULL CHECK (role IN ('admin','logistics','approver','viewer')),
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_login_at timestamptz
);
CREATE TABLE staff_sessions (
  id uuid PRIMARY KEY, user_id uuid NOT NULL REFERENCES staff_users ON DELETE CASCADE,
  secret_hash text NOT NULL UNIQUE, csrf_token text NOT NULL,
  expires_at timestamptz NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX staff_sessions_expiry_idx ON staff_sessions(expires_at);
CREATE TABLE distributors (
  id uuid PRIMARY KEY, external_code text, name text NOT NULL, country text NOT NULL,
  address text NOT NULL DEFAULT '', pic_name text NOT NULL, pic_email text NOT NULL,
  pic_phone text NOT NULL DEFAULT '', pic_verified_at timestamptz,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','inactive')),
  storage_folder text NOT NULL UNIQUE, deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX distributors_search_idx ON distributors(lower(name));
CREATE TABLE distributor_change_reasons (
  id uuid PRIMARY KEY, distributor_id uuid NOT NULL REFERENCES distributors ON DELETE CASCADE,
  actor_id uuid NOT NULL REFERENCES staff_users, reason text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX distributors_status_country_idx ON distributors(status,country) WHERE deleted_at IS NULL;
CREATE TABLE invitations (
  id uuid PRIMARY KEY, distributor_id uuid NOT NULL REFERENCES distributors ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE, email text NOT NULL,
  state text NOT NULL DEFAULT 'active' CHECK (state IN ('active','revoked','used')),
  expires_at timestamptz NOT NULL, created_by uuid NOT NULL REFERENCES staff_users,
  created_at timestamptz NOT NULL DEFAULT now(), used_at timestamptz,
  delivery_method text NOT NULL CHECK (delivery_method IN ('email','manual')),
  form_version text NOT NULL,
  otp_hash text, otp_expires_at timestamptz, otp_attempts integer NOT NULL DEFAULT 0,
  otp_sent_at timestamptz, otp_requests integer NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX one_active_invitation_per_distributor ON invitations(distributor_id) WHERE state='active';
CREATE TABLE public_sessions (
  id uuid PRIMARY KEY, invitation_id uuid NOT NULL REFERENCES invitations ON DELETE CASCADE,
  secret_hash text NOT NULL UNIQUE, csrf_token text NOT NULL,
  expires_at timestamptz NOT NULL, verified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE csi_submissions (
  id uuid PRIMARY KEY, reference text NOT NULL UNIQUE,
  distributor_id uuid NOT NULL REFERENCES distributors ON DELETE CASCADE,
  invitation_id uuid NOT NULL UNIQUE REFERENCES invitations,
  version integer NOT NULL CHECK (version > 0), form_version text NOT NULL,
  form_snapshot jsonb NOT NULL, answers jsonb NOT NULL,
  company_name text NOT NULL, country text NOT NULL, pic_name text NOT NULL,
  pic_email text NOT NULL, port_of_discharge text NOT NULL,
  submitted_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(distributor_id,version)
);
CREATE TABLE generated_documents (
  submission_id uuid PRIMARY KEY REFERENCES csi_submissions ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','processing','stored','failed','uncertain')),
  storage_driver text, file_id text, file_path text, size_bytes integer, sha256 text,
  smb_status text NOT NULL DEFAULT 'not_applicable' CHECK (smb_status IN ('not_applicable','unknown','pending','synced')),
  error_code text, updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE FUNCTION prevent_csi_version_update() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Accepted CSI versions are immutable' USING ERRCODE='23514'; END;
$$;
CREATE TRIGGER csi_versions_immutable BEFORE UPDATE ON csi_submissions FOR EACH ROW EXECUTE FUNCTION prevent_csi_version_update();
CREATE TABLE outbox_jobs (
  id uuid PRIMARY KEY, kind text NOT NULL CHECK (kind IN ('email','pdf')),
  source_id uuid NOT NULL, distributor_id uuid REFERENCES distributors ON DELETE CASCADE,
  deduplication_key text NOT NULL UNIQUE, encrypted_payload text,
  status text NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','processing','completed','failed','uncertain','cancelled')),
  attempts integer NOT NULL DEFAULT 0, next_attempt_at timestamptz NOT NULL DEFAULT now(),
  started_at timestamptz, error_code text, created_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz
);
CREATE INDEX outbox_pending_idx ON outbox_jobs(next_attempt_at,created_at) WHERE status='queued';
CREATE TABLE app_settings (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  review_interval_days integer CHECK (review_interval_days BETWEEN 1 AND 3650),
  approver_roles text[] NOT NULL DEFAULT ARRAY['admin','approver']::text[],
  CHECK (cardinality(approver_roles)>0 AND approver_roles <@ ARRAY['admin','approver']::text[])
);
INSERT INTO app_settings(singleton) VALUES(true);
CREATE TABLE deletion_requests (
  id uuid PRIMARY KEY, target_id uuid NOT NULL,
  requester_id uuid NOT NULL REFERENCES staff_users, approver_id uuid REFERENCES staff_users,
  reason text NOT NULL, status text NOT NULL DEFAULT 'pending'
    CHECK(status IN ('pending','approved','rejected','completed','failed')),
  requested_at timestamptz NOT NULL DEFAULT now(), approved_at timestamptz,
  completed_at timestamptz, error_code text,
  CHECK(approver_id IS NULL OR approver_id <> requester_id)
);
CREATE UNIQUE INDEX one_pending_deletion ON deletion_requests(target_id) WHERE status IN ('pending','approved','failed');
