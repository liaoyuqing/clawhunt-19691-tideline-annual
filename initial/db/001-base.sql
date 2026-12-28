PRAGMA foreign_keys = ON;

CREATE TABLE stations (
  code TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  habitat TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT ''
);

CREATE TABLE taxa (
  code TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  group_name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT ''
);

CREATE TABLE surveys (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  station_code TEXT NOT NULL REFERENCES stations(code),
  survey_date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'submitted')),
  observer TEXT NOT NULL DEFAULT '未署名巡护员',
  protocol TEXT,
  duration_minutes INTEGER,
  distance_meters INTEGER,
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  submitted_at TEXT
);

CREATE TABLE observations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  survey_id INTEGER NOT NULL REFERENCES surveys(id) ON DELETE CASCADE,
  taxon_code TEXT NOT NULL REFERENCES taxa(code),
  individuals INTEGER NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);

CREATE INDEX idx_surveys_date ON surveys(survey_date);
CREATE INDEX idx_observations_survey ON observations(survey_id);
