CREATE TABLE audit_events (
    id uuid PRIMARY KEY,
    occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    actor_kind text NOT NULL CHECK (actor_kind IN ('staff', 'public', 'system')),
    actor_id uuid,
    action text NOT NULL CHECK (length(action) BETWEEN 1 AND 100),
    entity_type text NOT NULL CHECK (length(entity_type) BETWEEN 1 AND 50),
    entity_id uuid NOT NULL,
    request_id varchar(100),
    context jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(context) = 'object'),
    CONSTRAINT staff_audit_actor_required CHECK (actor_kind <> 'staff' OR actor_id IS NOT NULL)
);

CREATE INDEX audit_events_entity_time_idx ON audit_events (entity_type, entity_id, occurred_at DESC);
CREATE INDEX audit_events_actor_time_idx ON audit_events (actor_id, occurred_at DESC);
