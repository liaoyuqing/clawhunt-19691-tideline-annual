#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseCsv } from "./lib/harness.mjs";
import { SUITES } from "./suites/index.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const checks = [];
async function check(name, fn) {
  try {
    const detail = await fn();
    checks.push({ name, ok: true, detail: detail ?? "ok" });
  } catch (error) {
    checks.push({ name, ok: false, detail: error instanceof Error ? error.message : String(error) });
  }
}
function assert(condition, message) { if (!condition) throw new Error(message); }
function read(rel) { return fs.readFileSync(path.join(root, rel), "utf8"); }
function exists(rel) { return fs.existsSync(path.join(root, rel)); }

const requiredFiles = [
  "README.md", "TASK.md", "rubric.md", "LICENSE", "LICENSE-CONTENT", "PROVENANCE.md", "PROVENANCE.csv",
  "THIRD_PARTY.md", "THIRD_PARTY_LICENSES/next-license.md", "THIRD_PARTY_LICENSES/react-LICENSE.txt",
  "THIRD_PARTY_LICENSES/playwright-core-LICENSE.txt", "THIRD_PARTY_LICENSES/typescript-LICENSE.txt",
  "CHANGES/01-effort.md", "CHANGES/02-taxonomy.md", "CHANGES/03-breeding.md", "CHANGES/04-annual.md",
  "verifier/run.mjs", "verifier/manifest.mjs", "verifier/rubric.md", "verifier/lib/oracle.mjs", "verifier/lib/harness.mjs",
  "scripts/provenance.mjs", "evidence/reference.json", "evidence/alt.json", "evidence/initial-baseline.json",
  "evidence/initial-full.json", "evidence/control-browser-only.json", "evidence/control-created-at.json",
  "evidence/control-annual-parent.json", "evidence/control-hardcoded-annual.json",
  "evidence/clean-run.log", "evidence/clean-reference.json",
  "evidence/screenshots/ui-survey-submitted.png", "evidence/screenshots/ui-annual-2026.png",
];
const appDirs = [
  "initial", "reference", "variants/alt", "controls/control-browser-only",
  "controls/control-created-at", "controls/control-annual-parent", "controls/control-hardcoded-annual",
];

await check("required-files", () => {
  const missing = requiredFiles.filter((rel) => !exists(rel));
  assert(missing.length === 0, "missing: " + missing.join(", "));
  return `${requiredFiles.length} required files present`;
});

await check("apps-and-lockfiles", () => {
  for (const dir of appDirs) {
    for (const rel of ["package.json", "pnpm-lock.yaml", "pnpm-workspace.yaml", "db/seed-base.mjs", "scripts/reset-db.mjs", "scripts/migrate.mjs"]) {
      assert(exists(`${dir}/${rel}`), `${dir}/${rel} missing`);
    }
    const pkg = JSON.parse(read(`${dir}/package.json`));
    for (const script of ["dev", "build", "start", "typecheck", "db:reset", "db:migrate"]) {
      assert(pkg.scripts && typeof pkg.scripts[script] === "string", `${dir} package.json missing script ${script}`);
    }
    assert(pkg.dependencies && pkg.dependencies.next === "15.5.4", `${dir} must pin next 15.5.4`);
    const lock = read(`${dir}/pnpm-lock.yaml`);
    assert(lock.includes("lockfileVersion"), `${dir} lockfile missing lockfileVersion`);
    assert(lock.includes("15.5.4"), `${dir} lockfile missing next 15.5.4`);
  }
  assert(exists("package.json") && exists("pnpm-lock.yaml"), "root verifier lock files missing");
  return `${appDirs.length} apps with package.json + lockfile + scripts`;
});

await check("seed-counts", async () => {
  const base = await import(pathToFileURL(path.join(root, "initial", "db", "seed-base.mjs")).href);
  const baseRef = await import(pathToFileURL(path.join(root, "reference", "db", "seed-base.mjs")).href);
  const extra = await import(pathToFileURL(path.join(root, "reference", "db", "seed-extra.mjs")).href);
  assert(base.stations.length === 6, "station count must be 6");
  assert(base.baseTaxa.length === 10, "base taxa count must be 10");
  assert(base.baseSurveys.length === 24, "base survey count must be 24");
  const baseObs = base.baseSurveys.reduce((sum, survey) => sum + base.observationSpecs(survey).length, 0);
  assert(baseObs === 96, `base observation count must be 96, got ${baseObs}`);
  assert(baseRef.baseSurveys.length === 24 && extra.extraSurveys.length === 6, "reference extra surveys must be 6");
  const extraObs = extra.extraSurveys.reduce((sum, survey) => sum + survey.observations.length, 0);
  assert(extraObs === 18, `extra observation count must be 18, got ${extraObs}`);
  assert(extra.extraTaxa.length === 2, "split children must be 2");
  return "stations=6, base=10 taxa/24 surveys/96 observations, extra=2 taxa/6 surveys/18 observations";
});

await check("four-change-letters", () => {
  const c1 = read("CHANGES/01-effort.md");
  const c2 = read("CHANGES/02-taxonomy.md");
  const c3 = read("CHANGES/03-breeding.md");
  const c4 = read("CHANGES/04-annual.md");
  for (const [name, text, marker] of [["01", c1, "变更 01"], ["02", c2, "变更 02"], ["03", c3, "变更 03"], ["04", c4, "变更 04"]]) {
    assert(text.includes(marker), `change ${name} missing marker`);
    assert(text.length > 400, `change ${name} too short`);
  }
  assert(c1.includes("EFFORT_INVALID") && c1.includes("legacy-incomplete") && c1.includes("SURVEY_LOCKED"), "change 01 markers");
  assert(c2.includes("TAXON_RETIRED") && c2.includes("TAXON_NOT_EFFECTIVE") && c2.includes("2026-11-01"), "change 02 markers");
  assert(c3.includes("BAD_BREEDING_CODE") && c3.includes("P1") && c3.includes("C1") && c3.includes("possible"), "change 03 markers");
  assert(c4.includes("composite_records") && c4.includes("raw.csv") && c4.includes("BAD_YEAR"), "change 04 markers");
  return "four dated letters present with contract markers";
});

await check("verifier-inventory", () => {
  const ids = SUITES.map((suite) => suite.id);
  const expectedIds = ["smoke", "baseline", "annual-seed", "effort", "taxon", "breeding", "annual", "csv", "ui", "persistence", "performance", "migration"];
  assert(ids.join(",") === expectedIds.join(","), `suite ids mismatch: ${ids.join(",")}`);
  const tests = SUITES.flatMap((suite) => suite.tests);
  assert(tests.length === 54, `test count must be 54, got ${tests.length}`);
  const testIds = tests.map((test) => test.id);
  assert(new Set(testIds).size === testIds.length, "duplicate test id");
  for (const test of tests) {
    assert(typeof test.name === "string" && test.name.length > 0, `${test.id} missing name`);
    assert(typeof test.expected === "string" && test.expected.length > 0, `${test.id} missing expected`);
    assert(["smoke", "business"].includes(test.kind), `${test.id} invalid kind`);
  }
  const rubric = read("verifier/rubric.md");
  for (const id of expectedIds) assert(rubric.includes(`| ${id} |`), `rubric missing suite row ${id}`);
  return "12 suites, 54 unique tests, expected/kind present";
});

function loadReport(rel) { return JSON.parse(read(rel)); }
function failedIds(report) {
  return report.suites.flatMap((suite) => suite.tests).filter((test) => test.status !== "passed").map((test) => test.id);
}

await check("evidence-summaries", () => {
  const ref = loadReport("evidence/reference.json");
  const alt = loadReport("evidence/alt.json");
  for (const [name, report] of [["reference", ref], ["alt", alt]]) {
    assert(report.summary.exitCode === 0, `${name} exit must be 0`);
    assert(report.summary.total === 54 && report.summary.passed === 54 && report.summary.failed === 0, `${name} must be 54/54`);
  }
  const base = loadReport("evidence/initial-baseline.json");
  assert(base.summary.exitCode === 0 && base.summary.total === 11 && base.summary.passed === 11, "initial baseline must be 11/11");
  const full = loadReport("evidence/initial-full.json");
  assert(full.summary.exitCode === 1 && full.summary.failed > 0, "initial full run must fail new-rule suites");
  const expectedFailures = {
    "evidence/control-browser-only.json": ["effort-draft-may-omit", "effort-draft-rejects-invalid", "effort-patch-rules", "effort-submit-requirements", "migration-new-rules-active"],
    "evidence/control-created-at.json": ["baseline-observations", "taxon-pre-split-rejects-children", "taxon-boundary-submit", "taxon-reschedule-revalidation", "taxon-seed-cross-period-draft", "ui-error-annual-taxa"],
    "evidence/control-annual-parent.json": ["annual-seed-2026", "breeding-annual-exclusive", "annual-oracle-2026", "annual-oracle-2027", "annual-csv-oracle", "performance-scale-annual", "migration-raw-and-annual"],
    "evidence/control-hardcoded-annual.json": ["breeding-annual-exclusive", "annual-oracle-2026", "annual-oracle-2027", "annual-csv-oracle", "persistence-restart", "performance-scale-annual", "migration-raw-and-annual"],
  };
  for (const [rel, ids] of Object.entries(expectedFailures)) {
    const report = loadReport(rel);
    assert(report.summary.exitCode === 1, `${rel} must exit 1`);
    const failed = new Set(failedIds(report));
    for (const id of ids) assert(failed.has(id), `${rel} should fail ${id}`);
  }
  return "reference/alt 54/54; initial baseline 11/11; initial full fails 39; four controls caught";
});

await check("provenance-hashes", () => {
  const { header, rows } = parseCsv(read("PROVENANCE.csv"));
  assert(header.join(",") === "path,kind,source,generation,license,modifiable,sha256", "PROVENANCE.csv header");
  assert(rows.length > 200, `PROVENANCE.csv should list the package files, got ${rows.length}`);
  let checked = 0;
  for (const row of rows) {
    const [rel, , , , license, modifiable, sha] = row;
    assert(rel === "PROVENANCE.csv" ? false : true, "PROVENANCE.csv must not list itself");
    const full = path.join(root, rel);
    assert(fs.existsSync(full), `PROVENANCE lists missing file ${rel}`);
    const actual = crypto.createHash("sha256").update(fs.readFileSync(full)).digest("hex");
    assert(actual === sha, `sha256 mismatch for ${rel}`);
    assert(["MIT", "CC-BY-4.0", "SEE-LICENSE-FILE"].includes(license), `bad license value for ${rel}: ${license}`);
    assert(["yes", "no"].includes(modifiable), `bad modifiable value for ${rel}: ${modifiable}`);
    checked += 1;
  }
  return `${checked} files hashed and verified`;
});

await check("secret-pattern-scan", () => {
  const skipDirs = new Set(["node_modules", ".next", "data", ".git", "clean"]);
  const bad = [];
  const patterns = [/cph_[A-Za-z0-9]/, /gho_[A-Za-z0-9]/, /ghp_[A-Za-z0-9]/, /Authorization:\s*Bearer/i];
  function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) { if (!skipDirs.has(entry.name)) walk(full); continue; }
      if (!entry.isFile() || /\.(png|db|db-wal|db-shm|db-journal)$/.test(entry.name)) continue;
      const rel = path.relative(root, full).split(path.sep).join("/");
      if (rel === "verifier/manifest.mjs") continue;
      const text = fs.readFileSync(full, "utf8");
      for (const pattern of patterns) if (pattern.test(text)) bad.push(rel);
    }
  }
  walk(root);
  assert(bad.length === 0, "secret-like pattern in: " + Array.from(new Set(bad)).join(", "));
  return "no platform key or Authorization Bearer pattern";
});

for (const item of checks) console.log(`${item.ok ? "PASS" : "FAIL"} ${item.name}: ${item.detail}`);
const failed = checks.filter((item) => !item.ok);
console.log(`manifest: checks=${checks.length} passed=${checks.length - failed.length} failed=${failed.length}`);
process.exit(failed.length === 0 ? 0 : 1);