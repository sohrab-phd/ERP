-- Retain historical classification values as immutable historical data. New
-- physical stations do not require or acquire an operation classification.
ALTER TABLE production.station_catalog ALTER COLUMN operation_type DROP NOT NULL;
ALTER TABLE production.station_catalog ADD COLUMN description text
  CHECK (description IS NULL OR length(description) <= 480);
