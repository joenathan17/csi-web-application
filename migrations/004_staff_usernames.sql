ALTER TABLE staff_users ADD COLUMN username text;

-- Preserve account IDs, password hashes, access settings, and existing sessions.
-- Deterministically resolve collisions between email prefixes and generated suffixes.
DO $$
DECLARE account record; base text; candidate text; suffix text; attempt integer;
BEGIN
  FOR account IN SELECT id,email FROM staff_users ORDER BY created_at,id LOOP
    base := regexp_replace(lower(split_part(account.email,'@',1)),'[^a-z0-9._-]','-','g');
    base := regexp_replace(base,'^[^a-z0-9]+','','g');
    IF base='' THEN base := 'staff'; END IF;
    base := left(rpad(base,GREATEST(length(base),3),'_'),32);
    candidate := base; attempt := 1;
    WHILE EXISTS(SELECT 1 FROM staff_users WHERE username=candidate) LOOP
      attempt := attempt+1; suffix := '-'||attempt::text;
      candidate := left(base,32-length(suffix))||suffix;
    END LOOP;
    UPDATE staff_users SET username=candidate WHERE id=account.id;
  END LOOP;
END $$;

ALTER TABLE staff_users ALTER COLUMN username SET NOT NULL;
ALTER TABLE staff_users ADD CONSTRAINT staff_username_format
  CHECK(username ~ '^[a-z0-9][a-z0-9._-]{2,31}$');
ALTER TABLE staff_users ADD CONSTRAINT staff_username_unique UNIQUE(username);
