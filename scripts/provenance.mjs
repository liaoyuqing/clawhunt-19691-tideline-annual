#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const skipDirs = new Set(["node_modules", ".next", "data", ".git", "clean"]);
const skipExt = new Set([".db", ".db-wal", ".db-shm", ".db-journal"]);
const files = [];

function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const full = path.join(dir, entry.name);
    const rel = path.relative(root, full).split(path.sep).join("/");
    if (entry.isDirectory()) {
      if (skipDirs.has(entry.name)) continue;
      walk(full);
    } else if (entry.isFile()) {
      if (rel === "PROVENANCE.csv" || entry.name === "tsconfig.tsbuildinfo") continue;
      if (skipExt.has(path.extname(entry.name))) continue;
      files.push(rel);
    }
  }
}
walk(root);
files.sort();

function classify(rel) {
  if (rel.startsWith("THIRD_PARTY_LICENSES/")) {
    return { kind: "third_party_license", source: "dependency-license", generation: "copied-from-installed-package", license: "SEE-LICENSE-FILE", modifiable: "no" };
  }
  if (rel.startsWith("evidence/")) {
    return { kind: "evidence", source: "original", generation: "generated-by-verifier", license: "CC-BY-4.0", modifiable: "yes" };
  }
  if (rel === "LICENSE") {
    return { kind: "docs", source: "original", generation: "handwritten", license: "MIT", modifiable: "no" };
  }
  if (rel === "LICENSE-CONTENT") {
    return { kind: "docs", source: "original", generation: "handwritten", license: "CC-BY-4.0", modifiable: "no" };
  }
  if (/(^|\/)db\/seed-[^/]+\.mjs$/.test(rel)) {
    return { kind: "data", source: "original", generation: "deterministic-seed", license: "CC-BY-4.0", modifiable: "yes" };
  }
  const ext = path.extname(rel).toLowerCase();
  if (ext === ".md" || rel === "THIRD_PARTY.md" || rel === "PROVENANCE.md") {
    return { kind: "docs", source: "original", generation: "handwritten", license: "CC-BY-4.0", modifiable: "yes" };
  }
  if (ext === ".csv") {
    return { kind: "data", source: "original", generation: "handwritten", license: "CC-BY-4.0", modifiable: "yes" };
  }
  return { kind: "code", source: "original", generation: "handwritten", license: "MIT", modifiable: "yes" };
}

function csvEscape(value) {
  const text = String(value ?? "");
  return /[",\r\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
}

const header = ["path", "kind", "source", "generation", "license", "modifiable", "sha256"];
const lines = [header.join(",")];
for (const rel of files) {
  const meta = classify(rel);
  const hash = crypto.createHash("sha256").update(fs.readFileSync(path.join(root, rel))).digest("hex");
  lines.push([rel, meta.kind, meta.source, meta.generation, meta.license, meta.modifiable, hash].map(csvEscape).join(","));
}
const out = path.join(root, "PROVENANCE.csv");
fs.writeFileSync(out, lines.join("\n") + "\n", "utf8");
console.log("wrote PROVENANCE.csv rows=" + files.length + " sha256=" + crypto.createHash("sha256").update(fs.readFileSync(out)).digest("hex"));
