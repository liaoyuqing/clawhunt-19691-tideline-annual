import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";

export type SqlParam = string | number | null;

type DbHolder = { file: string; db: DatabaseSync };
type GlobalWithDb = typeof globalThis & { __tidelineDb?: DbHolder };

export function dataDir(): string {
  return process.env.TL_DATA_DIR ? path.resolve(process.env.TL_DATA_DIR) : path.join(process.cwd(), "data");
}

export function dbFile(): string {
  return path.join(dataDir(), "tideline.db");
}

export function getDb(): DatabaseSync {
  const g = globalThis as GlobalWithDb;
  const file = dbFile();
  if (g.__tidelineDb && g.__tidelineDb.file === file) return g.__tidelineDb.db;
  fs.mkdirSync(dataDir(), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec("PRAGMA foreign_keys = ON;");
  g.__tidelineDb = { file, db };
  return db;
}

export function all<T>(sql: string, ...params: SqlParam[]): T[] {
  return getDb().prepare(sql).all(...params) as unknown as T[];
}

export function get<T>(sql: string, ...params: SqlParam[]): T | undefined {
  return getDb().prepare(sql).get(...params) as unknown as T | undefined;
}

export function run(sql: string, ...params: SqlParam[]): { changes: number; lastInsertRowid: number } {
  const result = getDb().prepare(sql).run(...params);
  return { changes: Number(result.changes), lastInsertRowid: Number(result.lastInsertRowid) };
}
