import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { stations, baseTaxa, baseSurveys, observationSpecs } from '../db/seed-base.mjs';
import { extraTaxa, extraSurveys } from '../db/seed-extra.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = process.env.TL_DATA_DIR ? path.resolve(process.env.TL_DATA_DIR) : path.join(root, 'data');
fs.mkdirSync(dataDir, { recursive: true });
const dbPath = path.join(dataDir, 'tideline.db');
for (const suffix of ['', '-wal', '-shm', '-journal']) {
  fs.rmSync(dbPath + suffix, { force: true });
}
const migration = spawnSync(process.execPath, [path.join(root, 'scripts', 'migrate.mjs')], {
  cwd: root,
  env: { ...process.env, TL_DATA_DIR: dataDir },
  stdio: 'inherit'
});
if (migration.status !== 0) {
  throw new Error('migration failed with exit code ' + migration.status);
}
const db = new DatabaseSync(dbPath);
db.exec('PRAGMA foreign_keys = ON;');

const insertStation = db.prepare('INSERT INTO stations (code, name, habitat, description) VALUES (?, ?, ?, ?)');
for (const s of stations) insertStation.run(s.code, s.name, s.habitat, s.description);

const insertTaxon = db.prepare(
  'INSERT OR IGNORE INTO taxa (code, name, group_name, description, parent_code, effective_from, retired_on) VALUES (?, ?, ?, ?, ?, ?, ?)'
);
for (const t of baseTaxa) {
  insertTaxon.run(t.code, t.name, t.groupName, t.description, null, '2000-01-01', t.code === 'TL-042' ? '2026-11-01' : null);
}
for (const t of extraTaxa) {
  insertTaxon.run(t.code, t.name, t.groupName, t.description, t.parentCode, t.effectiveFrom, t.retiredOn);
}

const insertSurvey = db.prepare(
  'INSERT INTO surveys (id, station_code, survey_date, status, observer, protocol, duration_minutes, distance_meters, notes, created_at, submitted_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
);
const insertObs = db.prepare('INSERT INTO observations (survey_id, taxon_code, individuals, note, breeding_code, created_at) VALUES (?, ?, ?, ?, ?, ?)');
let obsCount = 0;
db.exec('BEGIN');
try {
  for (const survey of baseSurveys) {
    insertSurvey.run(
      survey.id, survey.stationCode, survey.surveyDate, survey.status, survey.observer,
      survey.protocol, survey.durationMinutes, survey.distanceMeters, survey.notes,
      survey.surveyDate + 'T08:00:00.000Z', survey.status === 'submitted' ? survey.surveyDate + 'T10:00:00.000Z' : null
    );
    const specs = observationSpecs(survey);
    for (let j = 0; j < specs.length; j += 1) {
      const spec = specs[j];
      insertObs.run(survey.id, spec.taxonCode, spec.individuals, spec.note, null, survey.surveyDate + 'T08:3' + j + ':00.000Z');
      obsCount += 1;
    }
  }
  for (const survey of extraSurveys) {
    insertSurvey.run(
      survey.id, survey.stationCode, survey.surveyDate, survey.status, survey.observer,
      survey.protocol, survey.durationMinutes, survey.distanceMeters, survey.notes,
      survey.surveyDate + 'T08:00:00.000Z', survey.status === 'submitted' ? survey.surveyDate + 'T10:00:00.000Z' : null
    );
    survey.observations.forEach((spec, j) => {
      insertObs.run(survey.id, spec.taxonCode, spec.individuals, spec.note, spec.breedingCode ?? null, survey.surveyDate + 'T08:3' + j + ':00.000Z');
      obsCount += 1;
    });
  }
  db.exec('COMMIT');
} catch (error) {
  db.exec('ROLLBACK');
  throw error;
}
db.close();
console.log('reset ok surveys=' + (baseSurveys.length + extraSurveys.length) + ' observations=' + obsCount + ' dataDir=' + dataDir);
