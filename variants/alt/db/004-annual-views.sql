-- Alternate implementation: aggregate through SQL views and CTEs.
CREATE VIEW IF NOT EXISTS v_leaf_taxa AS
SELECT t.code AS code
FROM taxa t
WHERE t.code NOT IN (SELECT DISTINCT parent_code FROM taxa WHERE parent_code IS NOT NULL);

CREATE VIEW IF NOT EXISTS v_annual_entries AS
SELECT
  s.id AS survey_id,
  s.station_code AS station_code,
  s.survey_date AS survey_date,
  o.taxon_code AS taxon_code,
  o.breeding_code AS breeding_code,
  CASE WHEN o.taxon_code IN (SELECT code FROM v_leaf_taxa) THEN 0 ELSE 1 END AS is_composite,
  CASE substr(COALESCE(o.breeding_code, ''), 1, 1)
    WHEN 'C' THEN 3
    WHEN 'R' THEN 2
    WHEN 'P' THEN 1
    ELSE 0
  END AS breeding_rank
FROM surveys s
JOIN observations o ON o.survey_id = s.id
WHERE s.status = 'submitted'
  AND typeof(s.duration_minutes) = 'integer'
  AND (s.distance_meters IS NULL OR typeof(s.distance_meters) = 'integer')
  AND (
    (s.protocol = 'stationary' AND s.duration_minutes BETWEEN 1 AND 1440 AND s.distance_meters IS NULL)
    OR (s.protocol = 'traveling' AND s.duration_minutes BETWEEN 1 AND 1440 AND s.distance_meters BETWEEN 1 AND 100000)
  );
