#!/usr/bin/env node
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createHttp, sleep } from "./lib/harness.mjs";
import { SUITES } from "./suites/index.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "..");
const isWin = process.platform === "win32";
const HOST = process.env.TL_VERIFY_HOST || ["127", "0", "0", "1"].join(".");
const pnpmCmd = isWin ? "pnpm.cmd" : "pnpm";

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (!arg.startsWith("--")) continue;
    const key = arg.slice(2);
    const next = argv[i + 1];
    if (next !== undefined && !next.startsWith("--")) { out[key] = next; i += 1; }
    else out[key] = true;
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
const appDir = path.resolve(repoRoot, String(args["app-dir"] ?? "reference"));
const initialDir = path.resolve(repoRoot, String(args["initial-dir"] ?? "initial"));
const outPath = args.out ? path.resolve(repoRoot, String(args.out)) : null;
const suiteFilter = args.suites ? String(args.suites).split(",").map((s) => s.trim()).filter(Boolean) : null;

function appLabel() {
  const relative = path.relative(repoRoot, appDir).split(path.sep).join("/");
  return relative && !relative.startsWith("..") ? relative : path.basename(appDir);
}

function runPnpm(cwd, script, env, label) {
  const result = spawnSync(pnpmCmd, [script], {
    cwd,
    env: { ...process.env, ...env },
    encoding: "utf8",
    shell: isWin,
    timeout: 600000,
    maxBuffer: 24 * 1024 * 1024
  });
  if (result.error) throw new Error(`${label}: ${result.error.message}`);
  if (result.status !== 0) {
    throw new Error(`${label} failed with exit code ${result.status}\n${String(result.stdout ?? "").slice(-1500)}\n${String(result.stderr ?? "").slice(-2500)}`);
  }
  return { status: result.status, stdout: result.stdout ?? "", stderr: result.stderr ?? "" };
}

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.on("error", reject);
    srv.listen(0, HOST, () => {
      const port = srv.address().port;
      srv.close(() => resolve(port));
    });
  });
}

let server = null;
let serverLogs = "";
let baseUrl = "";
let http = createHttp(() => baseUrl);
let dataDir = "";
const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), "tideline-verify-"));
dataDir = path.join(dataRoot, "data");

async function startServer(dir) {
  const nextBin = path.join(appDir, "node_modules", "next", "dist", "bin", "next");
  if (!fs.existsSync(nextBin)) {
    throw new Error("Next.js is not installed in the app directory; run pnpm install --frozen-lockfile there first");
  }
  const port = args.port ? Number(args.port) : await freePort();
  serverLogs = "";
  server = spawn(process.execPath, [nextBin, "start", "-p", String(port)], {
    cwd: appDir,
    env: { ...process.env, TL_DATA_DIR: dir, PORT: String(port), NODE_ENV: "production" },
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true
  });
  server.stdout.on("data", (chunk) => { serverLogs = (serverLogs + chunk.toString()).slice(-8000); });
  server.stderr.on("data", (chunk) => { serverLogs = (serverLogs + chunk.toString()).slice(-8000); });
  baseUrl = `http://${HOST}:${port}`;
  http = createHttp(() => baseUrl);
  const deadline = Date.now() + 90000;
  while (Date.now() < deadline) {
    if (server.exitCode !== null) throw new Error(`server exited early with code ${server.exitCode}\n${serverLogs}`);
    try {
      const res = await fetch(baseUrl + "/api/health");
      if (res.ok) {
        const body = await res.json().catch(() => null);
        if (body && body.ok === true) return;
      }
    } catch { /* not ready yet */ }
    await sleep(400);
  }
  throw new Error("server did not become healthy within 90 seconds\n" + serverLogs);
}

async function stopServer() {
  if (!server) return;
  const child = server;
  server = null;
  if (isWin) {
    try { spawnSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore" }); } catch { /* ignore */ }
  } else {
    try { child.kill("SIGTERM"); } catch { /* ignore */ }
  }
  await sleep(700);
}

const ctx = {
  appName: appLabel(),
  root: repoRoot,
  isWin,
  state: {},
  get baseUrl() { return baseUrl; },
  get http() { return http; },
  get dataDir() { return dataDir; },
  async restartServer() {
    await stopServer();
    await startServer(dataDir);
  },
  async switchToMigratedV1Data() {
    await stopServer();
    const migrationData = path.join(dataRoot, "migration-data");
    runPnpm(initialDir, "db:reset", { TL_DATA_DIR: migrationData }, "initial app db:reset (migration fixture)");
    runPnpm(appDir, "db:migrate", { TL_DATA_DIR: migrationData }, "candidate app db:migrate");
    dataDir = migrationData;
    await startServer(dataDir);
  },
  async screenshot(page, name) {
    if (!args["shots-dir"]) return null;
    const dir = path.resolve(repoRoot, String(args["shots-dir"]));
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, String(name).endsWith(".png") ? String(name) : String(name) + ".png");
    await page.screenshot({ path: file, fullPage: true });
    return path.relative(repoRoot, file).split(path.sep).join("/");
  }
};

function writeReport(report) {
  if (outPath) {
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, JSON.stringify(report, null, 2) + "\n", "utf8");
  }
}

async function cleanup() {
  await stopServer();
  try { fs.rmSync(dataRoot, { recursive: true, force: true }); } catch { /* ignore */ }
}

const startedAt = new Date().toISOString();
let exitCode = 0;
try {
  const enabled = SUITES.filter((suite) => {
    if (suiteFilter && !suiteFilter.includes(suite.id)) return false;
    if (suite.id === "ui" && args["skip-ui"]) return false;
    if (suite.id === "performance" && args["skip-performance"]) return false;
    if (suite.id === "migration" && args["skip-migration"]) return false;
    return true;
  });
  if (!fs.existsSync(path.join(appDir, "package.json"))) {
    throw new Error(`app directory not found: ${appDir}`);
  }
  if (!args["skip-build"]) runPnpm(appDir, "build", { TL_DATA_DIR: dataDir }, "pnpm build");
  if (!args["skip-reset"]) runPnpm(appDir, "db:reset", { TL_DATA_DIR: dataDir }, "pnpm db:reset");
  await startServer(dataDir);

  const suiteResults = [];
  for (const suite of enabled) {
    const suiteResult = { id: suite.id, title: suite.title, passed: true, tests: [] };
    for (const test of suite.tests) {
      const testStarted = Date.now();
      try {
        const actual = await test.run(ctx);
        suiteResult.tests.push({
          id: test.id, name: test.name, kind: test.kind, expected: test.expected,
          actual: actual === undefined ? "ok" : String(actual), status: "passed", durationMs: Date.now() - testStarted
        });
      } catch (error) {
        suiteResult.passed = false;
        suiteResult.tests.push({
          id: test.id, name: test.name, kind: test.kind, expected: test.expected,
          actual: "", status: "failed", error: error instanceof Error ? error.message : String(error),
          durationMs: Date.now() - testStarted
        });
      }
    }
    if (typeof suite.after === "function") {
      try { await suite.after(ctx); } catch (error) { console.error(`[verifier] suite ${suite.id} cleanup failed: ${error instanceof Error ? error.message : error}`); }
    }
    suiteResults.push(suiteResult);
    const passedCount = suiteResult.tests.filter((t) => t.status === "passed").length;
    console.log(`[verifier] ${suite.id}: ${passedCount}/${suiteResult.tests.length} passed`);
  }

  const allTests = suiteResults.flatMap((suite) => suite.tests);
  const passed = allTests.filter((test) => test.status === "passed").length;
  const failed = allTests.length - passed;
  const smoke = allTests.filter((test) => test.kind === "smoke");
  const business = allTests.filter((test) => test.kind === "business");
  exitCode = failed === 0 ? 0 : 1;
  const report = {
    schema: "tideline-verifier/1",
    app: ctx.appName,
    environment: { node: process.version, platform: process.platform },
    startedAt,
    finishedAt: new Date().toISOString(),
    suites: suiteResults,
    summary: {
      exitCode,
      total: allTests.length,
      passed,
      failed,
      smoke: { total: smoke.length, passed: smoke.filter((t) => t.status === "passed").length },
      business: { total: business.length, passed: business.filter((t) => t.status === "passed").length }
    }
  };
  writeReport(report);
  console.log(`[verifier] summary: total=${allTests.length} passed=${passed} failed=${failed} exit=${exitCode}`);
} catch (error) {
  exitCode = 2;
  console.error("[verifier] setup failed:", error instanceof Error ? error.message : error);
  writeReport({
    schema: "tideline-verifier/1",
    app: appLabel(),
    environment: { node: process.version, platform: process.platform },
    startedAt,
    finishedAt: new Date().toISOString(),
    suites: [],
    setupError: error instanceof Error ? error.message : String(error),
    summary: { exitCode, total: 0, passed: 0, failed: 0 }
  });
} finally {
  await cleanup();
}

process.exit(exitCode);
