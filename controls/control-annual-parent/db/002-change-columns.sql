-- Change set 01-04 schema additions. Existing rows are left untouched.
ALTER TABLE observations ADD COLUMN breeding_code TEXT;
ALTER TABLE taxa ADD COLUMN parent_code TEXT;
ALTER TABLE taxa ADD COLUMN effective_from TEXT;
ALTER TABLE taxa ADD COLUMN retired_on TEXT;
CREATE INDEX IF NOT EXISTS idx_observations_taxon ON observations(taxon_code);
