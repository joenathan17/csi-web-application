ALTER TABLE distributors
  ADD COLUMN regional_manager_name text NOT NULL DEFAULT '',
  ADD COLUMN regional_manager_email text NOT NULL DEFAULT '',
  ADD COLUMN analyst_name text NOT NULL DEFAULT '',
  ADD COLUMN analyst_email text NOT NULL DEFAULT '',
  ADD CHECK ((regional_manager_name = '') = (regional_manager_email = '')),
  ADD CHECK ((analyst_name = '') = (analyst_email = ''));
