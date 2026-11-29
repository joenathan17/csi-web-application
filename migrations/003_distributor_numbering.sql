-- Keep allocated business numbers after hard deletion so they are never reused.
CREATE TABLE distributor_numbering (
  singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
  last_issued bigint CHECK(last_issued BETWEEN 0 AND 9007199254740991),
  initialized_at timestamptz
);
INSERT INTO distributor_numbering(singleton) VALUES(true);
CREATE TABLE distributor_number_reservations (
  number bigint PRIMARY KEY CHECK(number BETWEEN 1 AND 9007199254740991),
  distributor_id uuid NOT NULL,
  reserved_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX distributor_numeric_code_unique
  ON distributors((external_code::numeric)) WHERE external_code ~ '^[0-9]+$';
INSERT INTO distributor_number_reservations(number,distributor_id)
  SELECT external_code::bigint,id FROM distributors
  WHERE CASE WHEN external_code ~ '^[0-9]+$' THEN external_code::numeric END BETWEEN 1 AND 9007199254740991;
