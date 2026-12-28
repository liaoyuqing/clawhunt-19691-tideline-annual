import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// The initial release only has the base schema. This script creates it when absent
// and is a no-op on an existing database.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = process.env.TL_DATA_DIR ? path.resolve(process.env.TL_DATA_DIR) : path.join(root, 'data');
fs.mkdirSync(dataDir, { recursive: true });
const db = new DatabaseSync(path.join(dataDir, 'tideline.db'));
const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'surveys'").all();
if (tables.length === 0) {
  db.exec(fs.readFileSync(path.join(root, 'db', '001-base.sql'), 'utf8'));
  console.log('migrate: applied base schema');
} else {
  console.log('migrate: no pending migrations (v1 schema)');
}
db.close();
