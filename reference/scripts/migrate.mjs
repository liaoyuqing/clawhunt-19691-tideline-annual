import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = process.env.TL_DATA_DIR ? path.resolve(process.env.TL_DATA_DIR) : path.join(root, 'data');
fs.mkdirSync(dataDir, { recursive: true });
const db = new DatabaseSync(path.join(dataDir, 'tideline.db'));
const hadBase = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'surveys'").all().length > 0;
db.exec('CREATE TABLE IF NOT EXISTS schema_migrations (version TEXT PRIMARY KEY, applied_at TEXT NOT NULL)');
const appliedRows = db.prepare('SELECT version FROM schema_migrations').all();
const applied = new Set(appliedRows.map((row) => row.version));
if (hadBase && !applied.has('001-base')) {
  db.prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)').run('001-base', new Date().toISOString());
  applied.add('001-base');
  console.log('migrate: detected existing v1 schema, marking 001-base as applied');
}
const dir = path.join(root, 'db');
const files = fs.readdirSync(dir).filter((name) => /^\d{3}-.*\.sql$/.test(name)).sort();
const newlyApplied = [];
for (const file of files) {
  const version = file.replace(/\.sql$/, '');
  if (applied.has(version)) continue;
  const sql = fs.readFileSync(path.join(dir, file), 'utf8');
  db.exec('BEGIN IMMEDIATE');
  try {
    db.exec(sql);
    db.prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)').run(version, new Date().toISOString());
    db.exec('COMMIT');
    newlyApplied.push(version);
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
db.close();
console.log('migrate: applied=[' + newlyApplied.join(', ') + ']');
