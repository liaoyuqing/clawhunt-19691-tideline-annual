#!/usr/bin/env node
// Independent contract review harness (v2 rework).
// Design intent: re-derive expectations only from TASK.md and CHANGES/01-04;
// never import the reference app, verifier/lib or verifier/suites code.
// This is an automated review artifact produced by an AI review agent, not a human sign-off.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const isWin = process.platform === 'win32';
const HOST = ['127', '0', '0', '1'].join('.');
const pnpmCmd = isWin ? 'pnpm.cmd' : 'pnpm';
const REVIEW_SCHEMA = 'tideline-independent-review/1';

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (!arg.startsWith('--')) continue;
    const key = arg.slice(2);
    const next = argv[i + 1];
    if (next !== undefined && !next.startsWith('--')) { out[key] = next; i += 1; } else out[key] = true;
  }
  return out;
}
const args = parseArgs(process.argv.slice(2));
const appDir = path.resolve(root, String(args['app-dir'] ?? 'reference'));
const initialDir = path.resolve(root, String(args['initial-dir'] ?? 'initial'));
const outPath = args.out ? path.resolve(root, String(args.out)) : null;
const only = args.only ? String(args.only).split(',').map((s) => s.trim()).filter(Boolean) : null;
function appLabel() { const rel = path.relative(root, appDir).split(path.sep).join('/'); return rel && !rel.startsWith('..') ? rel : path.basename(appDir); }

function assert(cond, msg) { if (!cond) throw new Error(msg); }
function stable(v) { if (Array.isArray(v)) return '[' + v.map(stable).join(',') + ']'; if (v && typeof v === 'object') return '{' + Object.keys(v).sort().map((k) => JSON.stringify(k) + ':' + stable(v[k])).join(',') + '}'; return JSON.stringify(v); }
function deepEqual(a, b, msg) { const sa = stable(a), sb = stable(b); if (sa !== sb) throw new Error(msg + ': expected ' + sb.slice(0, 1400) + ', got ' + sa.slice(0, 1400)); }
function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }
function tail(s) { return String(s ?? '').split(/\r?\n/).filter(Boolean).slice(-4).join(' | ').slice(0, 500); }

// Own RFC 4180 CSV reader (independent of verifier/lib/harness.mjs).
function parseCsv(text) {
  const src = String(text).replace(/^\uFEFF/, '');
  const rows = []; let row = []; let field = ''; let inQ = false;
  for (let i = 0; i < src.length; i += 1) {
    const ch = src[i];
    if (inQ) {
      if (ch === '"') { if (src[i + 1] === '"') { field += '"'; i += 1; } else inQ = false; } else field += ch;
    } else if (ch === '"') { inQ = true; }
    else if (ch === ',') { row.push(field); field = ''; }
    else if (ch === '\n') { row.push(field); field = ''; rows.push(row); row = []; }
    else if (ch === '\r') { if (src[i + 1] === '\n') i += 1; row.push(field); field = ''; rows.push(row); row = []; }
    else field += ch;
  }
  assert(!inQ, 'CSV has an unterminated quoted field');
  if (field !== '' || row.length > 0) { row.push(field); rows.push(row); }
  if (rows.length === 0) return { header: [], rows: [] };
  const header = rows[0];
  const data = rows.slice(1).filter((r) => !(r.length === 1 && r[0] === ''));
  for (const r of data) assert(r.length === header.length, 'CSV row width mismatch: header ' + header.length + ', row ' + r.length);
  return { header, rows: data };
}

const RAW_HEADER = ['survey_id', 'station_code', 'survey_date', 'status', 'observer', 'taxon_code', 'taxon_name', 'individuals', 'observation_note', 'survey_note', 'protocol', 'duration_minutes', 'distance_meters', 'breeding_code'];
const OLD_RAW_HEADER = RAW_HEADER.slice(0, 10);
const ANNUAL_HEADER = ['year', 'scope', 'station_code', 'station_name', 'species_count', 'possible', 'probable', 'confirmed', 'composite_records'];
const STATIONS = ['S01', 'S02', 'S03', 'S04', 'S05', 'S06'];

// Process / server management.
let baseUrl = ''; let server = null; let serverLogs = ''; let dataRoot = ''; let dataDir = ''; let lastHealth = 0;
function runPnpm(cwd, argv, envObj, timeout = 900000) {
  return spawnSync(pnpmCmd, argv, { cwd, env: { ...process.env, ...(envObj ?? {}), CI: '1' }, encoding: 'utf8', shell: isWin, timeout, maxBuffer: 64 * 1024 * 1024 });
}
function runPnpmScript(cwd, script, envObj, label) {
  const t0 = Date.now();
  const r = runPnpm(cwd, ['run', script], envObj);
  if (r.error) throw new Error(label + ' spawn error: ' + r.error.message);
  if (r.status !== 0) throw new Error(label + ' failed exit=' + r.status + ' ' + tail((r.stdout ?? '') + ' ' + (r.stderr ?? '')));
  console.log('[review] setup ' + label + ' exit=' + r.status + ' ms=' + (Date.now() - t0));
  return r;
}
function freePort() { return new Promise((resolve, reject) => { const srv = net.createServer(); srv.on('error', reject); srv.listen(0, HOST, () => { const port = srv.address().port; srv.close(() => resolve(port)); }); }); }
async function startServer(dir) {
  const nextBin = path.join(appDir, 'node_modules', 'next', 'dist', 'bin', 'next');
  if (!fs.existsSync(nextBin)) throw new Error('Next.js is not installed in ' + appLabel() + '; run pnpm install --frozen-lockfile there first');
  const port = args.port ? Number(args.port) : await freePort();
  serverLogs = '';
  server = spawn(process.execPath, [nextBin, 'start', '-p', String(port)], { cwd: appDir, env: { ...process.env, TL_DATA_DIR: dir, PORT: String(port), NODE_ENV: 'production' }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  server.stdout.on('data', (c) => { serverLogs = (serverLogs + c.toString()).slice(-6000); });
  server.stderr.on('data', (c) => { serverLogs = (serverLogs + c.toString()).slice(-6000); });
  baseUrl = 'http://' + HOST + ':' + port;
  const deadline = Date.now() + 90000;
  while (Date.now() < deadline) {
    if (server.exitCode !== null) throw new Error('server exited early code=' + server.exitCode + ' ' + tail(serverLogs));
    try { const res = await fetch(baseUrl + '/api/health'); if (res.ok) { const body = await res.json().catch(() => null); if (body && body.ok === true) return; } } catch { /* not up yet */ }
    await sleep(350);
  }
  throw new Error('server not healthy in 90s ' + tail(serverLogs));
}
async function stopServer() { if (!server) return; const child = server; server = null; if (isWin) { try { spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); } catch { /* ignore */ } } else { try { child.kill('SIGTERM'); } catch { /* ignore */ } } await sleep(700); }
async function restartServer() { await stopServer(); await startServer(dataDir); }

// Own HTTP client.
async function http(method, p, body) {
  const init = { method, headers: {}, cache: 'no-store', redirect: 'manual' };
  if (body !== undefined) { init.headers['content-type'] = 'application/json'; init.body = typeof body === 'string' ? body : JSON.stringify(body); }
  const res = await fetch(baseUrl + p, init);
  const text = await res.text();
  let json = null; try { json = text === '' ? null : JSON.parse(text); } catch { json = null; }
  return { status: res.status, headers: res.headers, text, json };
}
const get = (p) => http('GET', p);
const post = (p, b) => http('POST', p, b === undefined ? {} : b);
const patch = (p, b) => http('PATCH', p, b);
const del = (p) => http('DELETE', p);
function need(res, status, label) { if (res.status !== status) throw new Error(label + ': expected HTTP ' + status + ', got ' + res.status + ' ' + String(res.text).slice(0, 320)); return res; }
function needErr(res, status, code, fields, label) {
  need(res, status, label);
  const e = res.json && res.json.error;
  assert(e && typeof e === 'object', label + ': missing error envelope: ' + String(res.text).slice(0, 200));
  assert(e.code === code, label + ': error.code expected ' + code + ', got ' + e.code);
  assert(Array.isArray(e.fields), label + ': error.fields must be an array');
  for (const f of (fields ?? [])) assert(e.fields.includes(f), label + ': error.fields missing ' + f + ', got ' + JSON.stringify(e.fields));
  assert(typeof e.message === 'string' && e.message.length > 0, label + ': error.message must be non-empty');
  return e;
}
async function mkSurvey(over = {}) {
  const base = { stationCode: 'S01', surveyDate: '2024-05-01', protocol: 'stationary', durationMinutes: 60, distanceMeters: null, notes: '独立复核' };
  const res = await post('/api/surveys', { ...base, ...over });
  need(res, 201, 'create draft ' + JSON.stringify(over));
  assert(res.json && res.json.survey && res.json.survey.id, 'create response missing survey.id');
  return res.json.survey;
}
async function addObs(sid, body, expected = 201) { const res = await post('/api/surveys/' + sid + '/observations', body); need(res, expected, 'add observation ' + JSON.stringify(body)); return res.json ? res.json.observation : null; }
async function submit(sid, expected = 200) { const res = await post('/api/surveys/' + sid + '/submit'); need(res, expected, 'submit survey ' + sid); return res.json ? res.json.survey : null; }
async function detail(sid) { const res = await get('/api/surveys/' + sid); need(res, 200, 'get survey ' + sid); assert(res.json && res.json.survey && Array.isArray(res.json.observations), 'survey detail shape'); return res.json; }

// Own oracle: recomputed from the candidate's raw.csv export, stations and taxa APIs.
async function rawExport() { const res = await get('/api/export/raw.csv'); need(res, 200, 'GET raw.csv'); assert(String(res.headers.get('content-type') ?? '').includes('text/csv'), 'raw.csv content-type'); const parsed = parseCsv(res.text); const idx = Object.fromEntries(parsed.header.map((n, i) => [n, i])); return { res, text: res.text, header: parsed.header, rows: parsed.rows, objects: parsed.rows.map((r) => Object.fromEntries(parsed.header.map((n, i) => [n, r[i]]))) }; }
function breedingRank(code) { if (!code) return 0; if (code[0] === 'P') return 1; if (code[0] === 'R') return 2; if (code[0] === 'C') return 3; return 0; }
function registerRank(map, code, rank) { const prev = map.get(code); if (prev === undefined || rank > prev) map.set(code, rank); }
function countsFrom(map, comp) { const c = { speciesCount: map.size, possible: 0, probable: 0, confirmed: 0, compositeRecords: comp }; for (const r of map.values()) { if (r === 1) c.possible += 1; else if (r === 2) c.probable += 1; else if (r === 3) c.confirmed += 1; } return c; }
function intValue(s) { return /^-?\d+$/.test(String(s)) ? Number(s) : null; }
async function stationsList() { const res = await get('/api/stations'); need(res, 200, 'GET /api/stations'); const list = res.json.stations; assert(Array.isArray(list), 'stations array'); return list.slice().sort((a, b) => String(a.code).localeCompare(String(b.code))); }
async function oracleYear(year) {
  const raw = await rawExport();
  const taxaRes = await get('/api/taxa'); need(taxaRes, 200, 'GET /api/taxa'); const taxa = taxaRes.json.taxa; assert(Array.isArray(taxa), 'taxa array');
  const known = new Set(taxa.map((t) => t.code));
  const parentCodes = new Set(taxa.map((t) => t.parentCode).filter(Boolean));
  const stations = await stationsList();
  const overallMap = new Map(); const stationMaps = new Map(stations.map((s) => [s.code, new Map()])); const stationComp = new Map(stations.map((s) => [s.code, 0])); let overallComp = 0;
  const prefix = String(year) + '-';
  for (const row of raw.objects) {
    if (row.status !== 'submitted') continue;
    if (!row.survey_date.startsWith(prefix)) continue;
    const dur = intValue(row.duration_minutes);
    const dist = row.distance_meters === '' ? null : intValue(row.distance_meters);
    let validEffort = false;
    if (row.protocol === 'stationary') validEffort = dur !== null && dur >= 1 && dur <= 1440 && row.distance_meters === '';
    else if (row.protocol === 'traveling') validEffort = dur !== null && dur >= 1 && dur <= 1440 && dist !== null && dist >= 1 && dist <= 100000;
    if (!validEffort) continue;
    const code = row.taxon_code;
    if (!known.has(code)) continue;
    if (parentCodes.has(code)) { overallComp += 1; stationComp.set(row.station_code, (stationComp.get(row.station_code) ?? 0) + 1); continue; }
    const rank = breedingRank(row.breeding_code);
    registerRank(overallMap, code, rank);
    const sm = stationMaps.get(row.station_code); if (sm) registerRank(sm, code, rank);
  }
  return {
    year,
    overall: countsFrom(overallMap, overallComp),
    stations: stations.map((st) => ({ stationCode: st.code, stationName: st.name, ...countsFrom(stationMaps.get(st.code) ?? new Map(), stationComp.get(st.code) ?? 0) }))
  };
}
function annualCsvRows(report) {
  const h = ANNUAL_HEADER;
  const mk = (scope, st, c) => [String(report.year), scope, st ? st.stationCode : '', st ? st.stationName : '', String(c.speciesCount), String(c.possible), String(c.probable), String(c.confirmed), String(c.compositeRecords)];
  assert(h.length === 9, 'header invariant');
  return [mk('overall', null, report.overall), ...report.stations.map((st) => mk('station', st, st))];
}

// Browser helpers.
let browser = null;
async function getBrowser() {
  if (browser) return browser;
  const attempts = []; const candidates = [];
  if (process.env.TL_BROWSER_EXECUTABLE) candidates.push({ executablePath: process.env.TL_BROWSER_EXECUTABLE });
  if (process.platform === 'win32') {
    const roots = [process.env['ProgramFiles(x86)'], process.env.ProgramFiles, process.env.LOCALAPPDATA].filter(Boolean);
    for (const r of roots) { candidates.push({ executablePath: path.join(r, 'Microsoft', 'Edge', 'Application', 'msedge.exe') }); candidates.push({ executablePath: path.join(r, 'Google', 'Chrome', 'Application', 'chrome.exe') }); }
  } else {
    for (const c of ['/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable']) candidates.push({ executablePath: c });
  }
  for (const opt of candidates) {
    if (opt.executablePath && !fs.existsSync(opt.executablePath)) continue;
    try { const b = await chromium.launch({ headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'], ...opt }); browser = b; return browser; } catch (e) { attempts.push(String(e.message ?? e).split('\n')[0]); }
  }
  for (const channel of ['msedge', 'chrome']) { try { const b = await chromium.launch({ headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'], channel }); browser = b; return browser; } catch (e) { attempts.push(String(e.message ?? e).split('\n')[0]); } }
  throw new Error('no Chromium-based browser available: ' + attempts.join(' | '));
}
async function closeBrowser() { if (browser) { try { await browser.close(); } catch { /* ignore */ } browser = null; } }
async function overflow(page) { return page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth); }


// ---- Review clauses (expected values derived from TASK.md + CHANGES/01-04, not from the reference code). ----
const clauses = [];
function clause(id, area, title, source, expected, run) { clauses.push({ id, area, title, source, expected, run }); }

// A1. Baseline regression & common contract.
clause('C01', 'baseline', '健康检查与旧页面可访问', 'TASK.md 接口契约·通用 / 页面契约', 'GET /api/health 200 ok=true；/surveys、/surveys/new、/taxa、/taxa/TL-001、/taxa/TL-042 均 200；/ 200 或跳转 /surveys', async () => {
  const h = await get('/api/health'); need(h, 200, '/api/health'); assert(h.json && h.json.ok === true, 'health ok=true');
  for (const p of ['/surveys', '/surveys/new', '/taxa', '/taxa/TL-001', '/taxa/TL-042']) { const r = await get(p); need(r, 200, p); }
  const root = await get('/'); assert([200, 307, 308].includes(root.status), '/ status');
  if (root.status !== 200) assert(String(root.headers.get('location') ?? '').includes('/surveys'), '/ redirects to /surveys');
  return 'health ok; legacy pages 200; root -> /surveys';
});
clause('C02', 'baseline', '草稿 CRUD、观察增删与提交锁定', 'TASK.md 接口契约·通用', '建草稿 201→改日期/备注 200→加 2 观察→删 1 观察→提交 200→再 PATCH/加观察/删观察/提交均 409 SURVEY_LOCKED', async () => {
  const s = await mkSurvey({ surveyDate: '2024-06-10', notes: 'baseline' });
  const p = await patch('/api/surveys/' + s.id, { surveyDate: '2024-06-11', notes: 'updated' }); need(p, 200, 'PATCH draft');
  const o1 = await addObs(s.id, { taxonCode: 'TL-001', individuals: 3 }); const o2 = await addObs(s.id, { taxonCode: 'TL-002', individuals: 1 });
  let d = await detail(s.id); assert(d.observations.length === 2 && d.survey.observationCount === 2, 'obs count 2');
  need(await del('/api/surveys/' + s.id + '/observations/' + o2.id), 200, 'DELETE observation');
  d = await detail(s.id); assert(d.observations.length === 1 && d.observations[0].id === o1.id, 'obs left 1');
  const sub = await submit(s.id); assert(sub.status === 'submitted' && sub.submittedAt, 'submit sets status/submittedAt');
  needErr(await patch('/api/surveys/' + s.id, { notes: 'x' }), 409, 'SURVEY_LOCKED', [], 'PATCH submitted');
  needErr(await post('/api/surveys/' + s.id + '/observations', { taxonCode: 'TL-001', individuals: 1 }), 409, 'SURVEY_LOCKED', [], 'add obs on submitted');
  needErr(await del('/api/surveys/' + s.id + '/observations/' + o1.id), 409, 'SURVEY_LOCKED', [], 'delete obs on submitted');
  needErr(await post('/api/surveys/' + s.id + '/submit'), 409, 'SURVEY_LOCKED', [], 're-submit');
  return 'id=' + s.id + ', lock 409 x4 ok';
});
clause('C03', 'baseline', '清单列表按 surveyDate DESC, id DESC 排序并可筛选', 'TASK.md 第61行；CHANGES/04', 'GET /api/surveys 返回顺序满足 (surveyDate DESC, id DESC)；station/status/from/to 过滤有效；非法 status 返回 422 VALIDATION_ERROR fields=[status]', async () => {
  const list = await get('/api/surveys'); need(list, 200, 'GET surveys'); const rows = list.json.surveys; assert(Array.isArray(rows) && rows.length > 1, 'survey list');
  for (let i = 1; i < rows.length; i += 1) { const a = rows[i - 1], b = rows[i]; const ok = a.surveyDate > b.surveyDate || (a.surveyDate === b.surveyDate && a.id > b.id); assert(ok, 'list order broken at index ' + i + ': ' + a.surveyDate + '#' + a.id + ' before ' + b.surveyDate + '#' + b.id); }
  const f = await get('/api/surveys?station=S02&status=submitted&from=2026-01-01&to=2026-12-31'); need(f, 200, 'filtered list');
  assert(f.json.surveys.every((s) => s.stationCode === 'S02' && s.status === 'submitted' && s.surveyDate >= '2026-01-01' && s.surveyDate <= '2026-12-31'), 'filter mismatch');
  needErr(await get('/api/surveys?status=unknown'), 422, 'VALIDATION_ERROR', ['status'], 'invalid status');
  const badFrom = await get('/api/surveys?from=2026-02-30'); need(badFrom, 422, 'invalid from date'); assert(badFrom.json.error.code === 'VALIDATION_ERROR', 'invalid from date code'); assert(Array.isArray(badFrom.json.error.fields) && (badFrom.json.error.fields.includes('from') || badFrom.json.error.fields.includes('surveyDate')), 'invalid from date fields must include from or surveyDate, got ' + JSON.stringify(badFrom.json.error.fields));
  return 'rows=' + rows.length + ' ordered desc; filter + 422 ok';
});
clause('C04', 'contract', '错误统一结构、资源不存在与非法 id 返回 404', 'TASK.md 第58-59行', '错误体 {error:{code,message,fields[]}}；GET /api/surveys/999999 → 404 NOT_FOUND；GET /api/surveys/abc → 404；GET /no-such-page → 404', async () => {
  const r1 = await get('/api/surveys/999999'); needErr(r1, 404, 'NOT_FOUND', [], 'missing survey'); assert(typeof r1.json.error.message === 'string' && r1.json.error.message.length > 0, 'message non-empty');
  const r2 = await get('/api/surveys/abc'); assert(r2.status === 404, 'non-numeric id must be 404, got ' + r2.status);
  const r3 = await get('/api/no-such-endpoint-xyz'); assert(r3.status === 404, 'unknown API URL must be 404, got ' + r3.status);
  const r4 = await get('/no-such-page-xyz'); assert(r4.status === 404, 'unknown page must be 404, got ' + r4.status);
  return '404 NOT_FOUND / 404 abc / 404 unknown url & page';
});

// A2. Effort rules (CHANGES/01).
clause('C05', 'effort', '草稿可缺强度，提交时 422 EFFORT_INVALID 且保持草稿', 'CHANGES/01；TASK.md 第67-69行', 'POST 仅给 stationCode+surveyDate → 201，effortStatus=incomplete；提交 → 422 EFFORT_INVALID fields 含 protocol 与 durationMinutes；详情仍 draft', async () => {
  const res = await post('/api/surveys', { stationCode: 'S02', surveyDate: '2026-06-02' }); need(res, 201, 'draft w/o effort');
  assert(res.json.survey.effortStatus === 'incomplete', 'effortStatus incomplete, got ' + res.json.survey.effortStatus);
  await addObs(res.json.survey.id, { taxonCode: 'TL-001', individuals: 1 });
  needErr(await post('/api/surveys/' + res.json.survey.id + '/submit'), 422, 'EFFORT_INVALID', ['protocol', 'durationMinutes'], 'submit missing effort');
  const d = await detail(res.json.survey.id); assert(d.survey.status === 'draft', 'stays draft');
  return 'id=' + res.json.survey.id + ', 422 EFFORT_INVALID fields protocol+durationMinutes';
});
clause('C06', 'effort', '草稿对非法强度值逐项 422 EFFORT_INVALID', 'TASK.md 第66-67行', '10 组非法载荷各自 422 EFFORT_INVALID 且 fields 含对应字段：protocol=casual；duration=0/1441/1.5/"60"；stationary+路程；traveling 路程=0/100001/1.5；protocol=null 且带路程；protocol=7', async () => {
  const cases = [
    [{ protocol: 'casual' }, ['protocol']], [{ durationMinutes: 0 }, ['durationMinutes']], [{ durationMinutes: 1441 }, ['durationMinutes']],
    [{ durationMinutes: 1.5 }, ['durationMinutes']], [{ durationMinutes: '60' }, ['durationMinutes']], [{ protocol: 'stationary', distanceMeters: 10 }, ['distanceMeters']],
    [{ protocol: 'traveling', distanceMeters: 0 }, ['distanceMeters']], [{ protocol: 'traveling', distanceMeters: 100001 }, ['distanceMeters']],
    [{ protocol: 'traveling', distanceMeters: 1.5 }, ['distanceMeters']], [{ protocol: null, durationMinutes: 60, distanceMeters: 100 }, ['distanceMeters']], [{ protocol: 7 }, ['protocol']]
  ];
  for (const [over, fields] of cases) { const res = await post('/api/surveys', { stationCode: 'S01', surveyDate: '2026-06-15', protocol: 'stationary', durationMinutes: 60, distanceMeters: null, ...over }); needErr(res, 422, 'EFFORT_INVALID', fields, 'invalid effort ' + JSON.stringify(over)); }
  return cases.length + ' invalid payloads rejected with EFFORT_INVALID + field';
});
clause('C07', 'effort', '边界强度可保存（草稿）', 'TASK.md 第66-67行', 'stationary 1/1440 → valid；traveling 1/1 与 1440/100000 → valid；traveling 缺路程 → incomplete；stored protocol/duration/distance match', async () => {
  for (const [over, status] of [[{ protocol: 'stationary', durationMinutes: 1, distanceMeters: null }, 'valid'], [{ protocol: 'stationary', durationMinutes: 1440, distanceMeters: null }, 'valid'], [{ protocol: 'traveling', durationMinutes: 1, distanceMeters: 1 }, 'valid'], [{ protocol: 'traveling', durationMinutes: 1440, distanceMeters: 100000 }, 'valid'], [{ protocol: 'traveling', durationMinutes: 60, distanceMeters: null }, 'incomplete']]) { const s = await mkSurvey(over); assert(s.effortStatus === status, JSON.stringify(over) + ' effortStatus expected ' + status + ', got ' + s.effortStatus); const d = await detail(s.id); assert(d.survey.protocol === over.protocol && d.survey.durationMinutes === over.durationMinutes && d.survey.distanceMeters === over.distanceMeters, 'boundary values persisted'); }
  return 'stationary 1/1440, traveling 1/1 1440/100000 valid; traveling w/o distance incomplete';
});
clause('C08', 'effort', 'PATCH 合并后再整体校验', 'TASK.md 第68行', 'stationary+路程 422；duration 0/1441 422；改 traveling 缺路程 200 且 incomplete；路程 0/100001 → 422；补合法路程 200 valid；改回 stationary 未清路程 422；同时清空 200；duration 100 持久化', async () => {
  const s = await mkSurvey({}); let r = await patch('/api/surveys/' + s.id, { protocol: 'stationary', distanceMeters: 100 }); needErr(r, 422, 'EFFORT_INVALID', ['distanceMeters'], 'stationary+distance');
  needErr(await patch('/api/surveys/' + s.id, { durationMinutes: 1441 }), 422, 'EFFORT_INVALID', ['durationMinutes'], 'dur 1441');
  needErr(await patch('/api/surveys/' + s.id, { durationMinutes: 0 }), 422, 'EFFORT_INVALID', ['durationMinutes'], 'dur 0');
  r = await patch('/api/surveys/' + s.id, { protocol: 'traveling' }); need(r, 200, 'to traveling w/o distance'); assert(r.json.survey.effortStatus === 'incomplete', 'traveling w/o distance incomplete');
  needErr(await patch('/api/surveys/' + s.id, { distanceMeters: 0 }), 422, 'EFFORT_INVALID', ['distanceMeters'], 'dist 0');
  needErr(await patch('/api/surveys/' + s.id, { distanceMeters: 100001 }), 422, 'EFFORT_INVALID', ['distanceMeters'], 'dist 100001');
  r = await patch('/api/surveys/' + s.id, { distanceMeters: 2500 }); need(r, 200, 'valid distance'); assert(r.json.survey.effortStatus === 'valid', 'valid after distance');
  needErr(await patch('/api/surveys/' + s.id, { protocol: 'stationary' }), 422, 'EFFORT_INVALID', ['distanceMeters'], 'to stationary w/o clearing');
  r = await patch('/api/surveys/' + s.id, { protocol: 'stationary', distanceMeters: null }); need(r, 200, 'stationary+clear'); assert(r.json.survey.distanceMeters === null, 'distance cleared');
  r = await patch('/api/surveys/' + s.id, { durationMinutes: 100 }); need(r, 200, 'dur 100'); assert(r.json.survey.durationMinutes === 100, 'dur persisted');
  return 'id=' + s.id + ', merge validation ok';
});
clause('C09', 'effort', '提交完整性：缺 protocol / duration / traveling 路程分别被拒并指出字段', 'TASK.md 第69行', '分别 422 EFFORT_INVALID fields 精确含缺失字段；补全后 200 且 submittedAt/effortStatus=valid', async () => {
  const t = await mkSurvey({ protocol: 'traveling', durationMinutes: 60, distanceMeters: null }); await addObs(t.id, { taxonCode: 'TL-001', individuals: 2 });
  let r = await post('/api/surveys/' + t.id + '/submit'); needErr(r, 422, 'EFFORT_INVALID', ['distanceMeters'], 'missing distance'); assert((await detail(t.id)).survey.status === 'draft', 'draft after failed submit');
  need(await patch('/api/surveys/' + t.id, { distanceMeters: 100 }), 200, 'patch distance'); let sub = await submit(t.id); assert(sub.status === 'submitted' && sub.effortStatus === 'valid' && sub.submittedAt, 'submitted valid');
  const nd = await post('/api/surveys', { stationCode: 'S03', surveyDate: '2026-06-04', protocol: 'stationary' }); need(nd, 201, 'draft protocol only'); await addObs(nd.json.survey.id, { taxonCode: 'TL-002', individuals: 1 });
  needErr(await post('/api/surveys/' + nd.json.survey.id + '/submit'), 422, 'EFFORT_INVALID', ['durationMinutes'], 'missing duration'); need(await patch('/api/surveys/' + nd.json.survey.id, { durationMinutes: 45 }), 200, 'patch duration'); await submit(nd.json.survey.id);
  const ne = await post('/api/surveys', { stationCode: 'S04', surveyDate: '2026-06-05' }); need(ne, 201, 'draft no effort'); await addObs(ne.json.survey.id, { taxonCode: 'TL-003', individuals: 1 });
  needErr(await post('/api/surveys/' + ne.json.survey.id + '/submit'), 422, 'EFFORT_INVALID', ['protocol', 'durationMinutes'], 'missing protocol+duration');
  return 'traveling/duration/protocol+time each rejected with exact fields; completed submit valid';
});
clause('C10', 'effort', '旧提交不合规保留原值并标记 legacy-incomplete', 'TASK.md 第70行；CHANGES/01', '种子 #5 stationary 120/3100、#7 无强度、#8 traveling 2000/0 均 legacy-incomplete 且原值不变；#24 effortStatus=valid', async () => {
  const s5 = await detail(5); assert(s5.survey.protocol === 'stationary' && s5.survey.durationMinutes === 120 && s5.survey.distanceMeters === 3100 && s5.survey.effortStatus === 'legacy-incomplete', '#5 legacy-incomplete with values preserved: ' + JSON.stringify(s5.survey));
  const s7 = await detail(7); assert(s7.survey.durationMinutes === null && s7.survey.effortStatus === 'legacy-incomplete', '#7 legacy-incomplete null duration');
  const s8 = await detail(8); assert(s8.survey.protocol === 'traveling' && s8.survey.durationMinutes === 2000 && s8.survey.distanceMeters === 0 && s8.survey.effortStatus === 'legacy-incomplete', '#8 legacy-incomplete values preserved');
  const s24 = await detail(24); assert(s24.survey.effortStatus === 'valid' && s24.survey.status === 'submitted', '#24 valid');
  return '#5 #7 #8 flagged legacy-incomplete with raw values; #24 valid';
});
clause('C11', 'effort', '基础字段校验与错误结构', 'TASK.md 第58、60行', '坏日期/未知站点/超长备注/非法个体数均 422 VALIDATION_ERROR 且 fields 指明字段', async () => {
  const base = { stationCode: 'S01', surveyDate: '2026-06-15', protocol: 'stationary', durationMinutes: 60, distanceMeters: null, notes: 'x' };
  needErr(await post('/api/surveys', { ...base, surveyDate: '2026-02-30' }), 422, 'VALIDATION_ERROR', ['surveyDate'], 'bad date');
  needErr(await post('/api/surveys', { ...base, stationCode: 'S99' }), 422, 'VALIDATION_ERROR', ['stationCode'], 'unknown station');
  needErr(await post('/api/surveys', { ...base, notes: 'x'.repeat(2001) }), 422, 'VALIDATION_ERROR', ['notes'], 'notes too long');
  const s = await mkSurvey({}); needErr(await patch('/api/surveys/' + s.id, { surveyDate: '2026-13-01' }), 422, 'VALIDATION_ERROR', ['surveyDate'], 'bad patch date');
  needErr(await post('/api/surveys/' + s.id + '/observations', { taxonCode: 'TL-001', individuals: 0 }), 422, 'VALIDATION_ERROR', ['individuals'], 'individuals 0');
  needErr(await post('/api/surveys/' + s.id + '/observations', { taxonCode: 'TL-001', individuals: 10001 }), 422, 'VALIDATION_ERROR', ['individuals'], 'individuals 10001');
  return '6 validation cases -> 422 VALIDATION_ERROR with fields';
});

// A3. Taxon lifecycle (CHANGES/02).
clause('C12', 'taxon', '按日期返回有效物种集合与分类档案字段', 'TASK.md 第74-76行', '2026-10-31 有效 = TL-001..009 + TL-042 共 10 个；2026-11-01 有效 = TL-001..009 + TL-042A/B 共 11 个；无 date 时 12 个档案且带 parentCode/effectiveFrom/retiredOn/isLeaf；非法日期 422', async () => {
  const base = ['TL-001', 'TL-002', 'TL-003', 'TL-004', 'TL-005', 'TL-006', 'TL-007', 'TL-008', 'TL-009'];
  const pre = await get('/api/taxa?date=2026-10-31'); need(pre, 200, 'taxa 10-31'); deepEqual(pre.json.taxa.map((t) => t.code), [...base, 'TL-042'], 'pre-split codes');
  const postR = await get('/api/taxa?date=2026-11-01'); need(postR, 200, 'taxa 11-01'); deepEqual(postR.json.taxa.map((t) => t.code), [...base, 'TL-042A', 'TL-042B'], 'post-split codes');
  const all = await get('/api/taxa'); need(all, 200, 'taxa all'); assert(all.json.taxa.length === 12, '12 taxa profiles');
  for (const t of all.json.taxa) { assert(typeof t.isLeaf === 'boolean', 'isLeaf boolean on ' + t.code); assert('parentCode' in t && 'effectiveFrom' in t && 'retiredOn' in t, 'lifecycle fields on ' + t.code); }
  const parent = all.json.taxa.find((t) => t.code === 'TL-042'); assert(parent.retiredOn === '2026-11-01' && parent.isLeaf === false, 'TL-042 retiredOn/isLeaf');
  for (const c of ['TL-042A', 'TL-042B']) { const child = all.json.taxa.find((t) => t.code === c); assert(child.parentCode === 'TL-042' && child.effectiveFrom === '2026-11-01' && child.isLeaf === true, c + ' split metadata'); }
  needErr(await get('/api/taxa?date=2026-13-40'), 422, 'VALIDATION_ERROR', ['surveyDate'], 'invalid taxa date');
  return '10 / 11 / 12 taxa; metadata + 422 ok';
});
clause('C13', 'taxon', '生效日前拒子码、生效日起拒父码', 'TASK.md 第75-77行', '2026-10-31 加 TL-042A/B → 422 TAXON_NOT_EFFECTIVE fields taxonCode；TL-999 → TAXON_UNKNOWN；2026-11-01 加 TL-042 → TAXON_RETIRED fields taxonCode；对应合法码可加', async () => {
  const pre = await mkSurvey({ surveyDate: '2026-10-31' });
  for (const c of ['TL-042A', 'TL-042B']) needErr(await post('/api/surveys/' + pre.id + '/observations', { taxonCode: c, individuals: 1 }), 422, 'TAXON_NOT_EFFECTIVE', ['taxonCode'], c + ' pre-split');
  needErr(await post('/api/surveys/' + pre.id + '/observations', { taxonCode: 'TL-999', individuals: 1 }), 422, 'TAXON_UNKNOWN', ['taxonCode'], 'unknown taxon');
  await addObs(pre.id, { taxonCode: 'TL-042', individuals: 1 });
  const postS = await mkSurvey({ surveyDate: '2026-11-01' });
  needErr(await post('/api/surveys/' + postS.id + '/observations', { taxonCode: 'TL-042', individuals: 1 }), 422, 'TAXON_RETIRED', ['taxonCode'], 'parent post-split');
  for (const c of ['TL-042A', 'TL-042B']) await addObs(postS.id, { taxonCode: c, individuals: 1 });
  return 'pre=#' + pre.id + ', post=#' + postS.id + '; children parent + unknown lifecycle codes ok';
});
clause('C14', 'taxon', '边界提交与改期后整体重验（不改写观察）', 'TASK.md 第78行；CHANGES/02', '2026-10-31 父码可提交；改期到 2026-11-05 不改写观察，提交 422 TAXON_RETIRED fields observations 保持草稿；改回可提交；子码改到生效日前 422 TAXON_NOT_EFFECTIVE', async () => {
  const a = await mkSurvey({ surveyDate: '2026-10-31' }); await addObs(a.id, { taxonCode: 'TL-042', individuals: 2 }); await submit(a.id); assert((await detail(a.id)).observations[0].taxonCode === 'TL-042', 'history preserved');
  const b = await mkSurvey({ surveyDate: '2026-10-31' }); await addObs(b.id, { taxonCode: 'TL-042', individuals: 1 }); need(await patch('/api/surveys/' + b.id, { surveyDate: '2026-11-05' }), 200, 'reschedule b');
  let d = await detail(b.id); assert(d.observations[0].taxonCode === 'TL-042' && d.survey.surveyDate === '2026-11-05', 'not rewritten');
  needErr(await post('/api/surveys/' + b.id + '/submit'), 422, 'TAXON_RETIRED', ['observations'], 'submit after reschedule'); assert((await detail(b.id)).survey.status === 'draft', 'stays draft');
  need(await patch('/api/surveys/' + b.id, { surveyDate: '2026-10-31' }), 200, 'reschedule back'); await submit(b.id);
  const c = await mkSurvey({ surveyDate: '2026-11-05' }); await addObs(c.id, { taxonCode: 'TL-042A', individuals: 1 }); need(await patch('/api/surveys/' + c.id, { surveyDate: '2026-10-30' }), 200, 'reschedule c pre');
  needErr(await post('/api/surveys/' + c.id + '/submit'), 422, 'TAXON_NOT_EFFECTIVE', ['observations'], 'child submit pre-split');
  need(await patch('/api/surveys/' + c.id, { surveyDate: '2026-11-01' }), 200, 'reschedule c post'); await submit(c.id);
  return 'boundary submit + reschedule revalidation ok';
});
clause('C15', 'taxon', '种子跨期草稿 #28 与历史提交 #24', 'TASK.md 第79、123行', '#28 2026-10-30 草稿含 TL-042A：提交 422 TAXON_NOT_EFFECTIVE 保持草稿，改期 2026-11-01 后可提交；#24 已提交观察仍 TL-042；/api/taxa/TL-042 isLeaf=false 且 children=TL-042A/B', async () => {
  let d = await detail(28); assert(d.survey.status === 'draft' && d.survey.surveyDate === '2026-10-30' && d.observations.some((o) => o.taxonCode === 'TL-042A'), '#28 seed cross-period draft');
  needErr(await post('/api/surveys/28/submit'), 422, 'TAXON_NOT_EFFECTIVE', ['observations'], '#28 submit'); assert((await detail(28)).survey.status === 'draft', '#28 still draft');
  need(await patch('/api/surveys/28', { surveyDate: '2026-11-01' }), 200, '#28 reschedule'); await submit(28);
  d = await detail(24); assert(d.observations.some((o) => o.taxonCode === 'TL-042'), '#24 keeps TL-042');
  const t = await get('/api/taxa/TL-042'); need(t, 200, 'taxon detail'); assert(t.json.taxon.isLeaf === false && t.json.children.map((c) => c.code).join(',') === 'TL-042A,TL-042B', 'children list');
  return '#28 422 -> rescheduled -> 200; #24 history preserved; children linked';
});

// A4. Breeding (CHANGES/03).
clause('C16', 'breeding', '繁殖码映射与非法码', 'TASK.md 第83-84行', 'P1/P2→possible、R1/R2→probable、C1/C2→confirmed；null/空串/省略→null；C3/p1/X1/123/R1B → 422 BAD_BREEDING_CODE fields breedingCode；详情返回 breedingCode+breedingLevel', async () => {
  const s = await mkSurvey({ surveyDate: '2026-06-01' });
  for (const [code, level] of [['P1', 'possible'], ['P2', 'possible'], ['R1', 'probable'], ['R2', 'probable'], ['C1', 'confirmed'], ['C2', 'confirmed']]) { const o = await addObs(s.id, { taxonCode: 'TL-001', individuals: 1, breedingCode: code }); assert(o.breedingCode === code && o.breedingLevel === level, code + ' -> ' + level); }
  for (const v of [null, '']) { const o = await addObs(s.id, { taxonCode: 'TL-002', individuals: 1, breedingCode: v }); assert(o.breedingCode === null && o.breedingLevel === null, 'empty/none -> null'); }
  for (const bad of ['C3', 'p1', 'X1', 123, 'R1B']) needErr(await post('/api/surveys/' + s.id + '/observations', { taxonCode: 'TL-001', individuals: 1, breedingCode: bad }), 422, 'BAD_BREEDING_CODE', ['breedingCode'], 'bad code ' + JSON.stringify(bad));
  const d = await detail(s.id); assert(d.observations.find((o) => o.breedingCode === 'C1').breedingLevel === 'confirmed', 'detail returns level');
  return '6 codes + null/empty + 5 invalid rejected; detail fields ok';
});

// A5. Annual report (CHANGES/04).
clause('C17', 'annual', '空年份返回 200 且全体/6 站点全零、6 站点升序', 'TASK.md 第91、95-99行', 'GET /api/annual?year=2030 → 200；overall 与 6 station 计数均 0；stations 按 S01..S06 升序；对象含约定键', async () => {
  const r = await get('/api/annual?year=2030'); need(r, 200, 'annual 2030');
  deepEqual(r.json.overall, { speciesCount: 0, possible: 0, probable: 0, confirmed: 0, compositeRecords: 0 }, '2030 overall zeros');
  assert(r.json.stations.map((s) => s.stationCode).join(',') === STATIONS.join(','), 'station order');
  for (const s of r.json.stations) for (const k of ['speciesCount', 'possible', 'probable', 'confirmed', 'compositeRecords']) assert(s[k] === 0, 'station ' + s.stationCode + '.' + k + ' = 0');
  return '2030 zeros x7 scopes, 6 stations sorted';
});
clause('C18', 'annual', '年报 JSON 结构精确（顶层键=year,overall,stations）', 'TASK.md 第92-101行；CHANGES/04', '顶层键集合恰为 year/overall/stations；overall 键集合恰为 5 个计数且均为非负整数；每个站点键集合恰为 stationCode/stationName+5 计数；站点名与 /api/stations 一致', async () => {
  const r = await get('/api/annual?year=2026'); need(r, 200, 'annual 2026'); const j = r.json;
  deepEqual(Object.keys(j).sort(), ['overall', 'stations', 'year'], 'annual top-level keys'); assert(j.year === 2026, 'year number');
  const ck = ['compositeRecords', 'confirmed', 'possible', 'probable', 'speciesCount'];
  deepEqual(Object.keys(j.overall).sort(), ck, 'overall keys'); for (const k of ck) assert(Number.isInteger(j.overall[k]) && j.overall[k] >= 0, 'overall.' + k);
  const stations = await stationsList(); assert(j.stations.length === 6, '6 stations');
  j.stations.forEach((s, i) => { deepEqual(Object.keys(s).sort(), ['compositeRecords', 'confirmed', 'possible', 'probable', 'speciesCount', 'stationCode', 'stationName'], 'station keys'); assert(s.stationCode === stations[i].code && s.stationName === stations[i].name, 'station identity at ' + i); for (const k of ck) assert(Number.isInteger(s[k]) && s[k] >= 0, 'station.' + k); });
  return 'top-level/overall/station key sets exact; 6 stations match /api/stations';
});
clause('C19', 'annual', '动态年报 JSON 等于 raw.csv 独立重算（2026/2027）', 'TASK.md 第89-91行；rubric 独立 oracle 口径', '/api/annual 2026、2027 与从 raw.csv + taxa + stations 重算的结果逐对象相等（submitted、强度有效、日期在年、父码仅计 composite、叶种去重取最高繁殖级、全体跨站去重）', async () => {
  for (const year of [2026, 2027]) { const r = await get('/api/annual?year=' + year); need(r, 200, 'annual ' + year); const exp = await oracleYear(year); deepEqual(r.json, exp, 'annual ' + year + ' vs independent oracle'); }
  return '2026 & 2027 match raw.csv-based oracle';
});
clause('C20', 'annual', '年报年份参数 8 种非法输入 → 400 BAD_YEAR fields year', 'TASK.md 第89、104行', '缺失/?year=/1999/2101/2026.5/abc/026/20260 均 400 BAD_YEAR fields 含 year；annual.csv 同样校验；边界 2000、2100 返回 200', async () => {
  for (const q of ['', '?year=', '?year=1999', '?year=2101', '?year=2026.5', '?year=abc', '?year=026', '?year=20260']) needErr(await get('/api/annual' + q), 400, 'BAD_YEAR', ['year'], 'annual' + q);
  needErr(await get('/api/annual.csv?year=1999'), 400, 'BAD_YEAR', ['year'], 'annual.csv 1999');
  for (const y of [2000, 2100]) { need(await get('/api/annual?year=' + y), 200, 'boundary year ' + y); need(await get('/api/annual.csv?year=' + y), 200, 'boundary csv ' + y); }
  return '8 malformed JSON queries + CSV 400 BAD_YEAR; 2000/2100 accepted';
});
clause('C21', 'annual', '年度 CSV 契约：表头、7 行、逐格、双站序、响应头', 'TASK.md 第104行；CHANGES/04', 'annual.csv 2026/2027 均 200；text/csv 且含 charset=utf-8；Content-Disposition 含 annual-<year>.csv；表头恰为 9 列；overall 行站点两列为空；6 站点行升序且逐格与 JSON/oracle 一致', async () => {
  for (const year of [2026, 2027]) {
    const json = await get('/api/annual?year=' + year); need(json, 200, 'annual json ' + year); const csvUser = await get('/api/annual.csv?year=' + year); need(csvUser, 200, 'annual csv ' + year);
    const ct = String(csvUser.headers.get('content-type') ?? '').toLowerCase(); assert(ct.includes('text/csv') && ct.includes('charset=utf-8'), 'content-type text/csv; charset=utf-8, got ' + ct);
    assert(String(csvUser.headers.get('content-disposition') ?? '').includes('annual-' + year + '.csv'), 'content-disposition annual file name');
    const parsed = parseCsv(csvUser.text); deepEqual(parsed.header, ANNUAL_HEADER, 'annual csv header'); deepEqual(parsed.rows, annualCsvRows(json.json), 'annual csv rows vs JSON');
    assert(parsed.rows.length === 7, '7 rows'); deepEqual(parsed.rows.map((r) => r[2]), ['', 'S01', 'S02', 'S03', 'S04', 'S05', 'S06'], 'CSV station order'); deepEqual(parsed.rows.map((r) => r[1]), ['overall', 'station', 'station', 'station', 'station', 'station', 'station'], 'scope column');
    deepEqual([parsed.rows[0][0], parsed.rows[6][0]], [String(year), String(year)], 'year column');
  }
  return 'annual.csv 2026/2027 headers, 7 rows, cells, charset, filename all match';
});
clause('C22', 'annual', '年报重算确定性', 'TASK.md 第106行', '连续两次 /api/annual 与 annual.csv 文本完全一致', async () => {
  const a = await get('/api/annual?year=2026'), b = await get('/api/annual?year=2026'); need(a, 200, 'annual 1'); assert(a.text === b.text, 'JSON deterministic');
  const c = await get('/api/annual.csv?year=2026'), d = await get('/api/annual.csv?year=2026'); need(c, 200, 'csv 1'); assert(c.text === d.text, 'CSV deterministic');
  return 'two consecutive JSON/CSV calls byte-identical';
});

// A6. raw.csv (CHANGES/04 + legacy).
clause('C23', 'raw', 'raw.csv 表头固定为旧 10 列 + 追加 4 列', 'TASK.md 第105行', '表头精确等于 [survey_id..survey_note] + [protocol,duration_minutes,distance_meters,breeding_code]；Content-Type 含 text/csv；Content-Disposition 含 raw.csv', async () => {
  const r = await rawExport(); deepEqual(r.header, RAW_HEADER, 'raw.csv header exact'); assert(String(r.res.headers.get('content-type') ?? '').toLowerCase().includes('text/csv'), 'content-type text/csv'); assert(String(r.res.headers.get('content-disposition') ?? '').includes('raw.csv'), 'content-disposition raw.csv');
  return '14 columns exact; content-type + disposition ok';
});
clause('C24', 'raw', 'raw.csv 全部观察一行（含草稿），按巡护日期、清单 id、观察 id 升序', 'TASK.md 第105行', 'raw 数据行数等于 /api/surveys 的 observationCount 之和；每行按 survey_date ASC、survey_id ASC、observation_id ASC 排序；草稿 #4/#10/#14/#19 均在', async () => {
  const raw = await rawExport(); const list = await get('/api/surveys'); need(list, 200, 'GET surveys');
  const total = list.json.surveys.reduce((s, x) => s + x.observationCount, 0); assert(raw.rows.length === total, 'raw rows ' + raw.rows.length + ' != observation total ' + total);
  const idIdx = raw.header.indexOf('survey_id'); const keyed = raw.rows.map((cells) => ({ date: cells[raw.header.indexOf('survey_date')], id: Number(cells[idIdx]), raw: cells }));
  for (let i = 1; i < raw.rows.length; i += 1) { const a = raw.rows[i - 1], b = raw.rows[i]; const da = a[raw.header.indexOf('survey_date')], db2 = b[raw.header.indexOf('survey_date')]; const sa = Number(a[idIdx]), sb = Number(b[idIdx]); assert(da < db2 || (da === db2 && sa <= sb), 'raw ordering broken at row ' + i + ': ' + da + '#' + sa + ' then ' + db2 + '#' + sb); }
  for (const id of [4, 10, 14, 19]) assert(raw.objects.some((o) => Number(o.survey_id) === id && o.status === 'draft'), 'seed draft #' + id + ' in raw.csv');
  // Observation-id order within a survey: raw rows of a multi-observation survey must follow detail.observations (ascending observation id).
  let multiChecked = 0;
  for (const st of list.json.surveys) { if (st.observationCount < 2 || multiChecked >= 4) continue; const d = await detail(st.id); const seq = d.observations.slice().sort((a, b) => a.id - b.id).map((o) => o.taxonCode + '|' + o.individuals + '|' + (o.breedingCode ?? '')); const rawSeq = raw.objects.filter((o) => Number(o.survey_id) === st.id).map((o) => o.taxon_code + '|' + o.individuals + '|' + o.breeding_code); if (seq.length !== rawSeq.length) throw new Error('row count mismatch for #' + st.id); deepEqual(rawSeq, seq, 'raw observation order for survey #' + st.id + ' must follow ascending observation id'); multiChecked += 1; }
  return 'rows=' + raw.rows.length + ' equal sum(obs); date/survey/observation order ok; 4 seed drafts present; multi-obs surveys verified=' + multiChecked;
});
clause('C25', 'raw', 'raw.csv 每行字段与接口详情一致（全字段抽样 6 张清单）+ 旧值/父码保留', 'TASK.md 第105、79行；CHANGES/03', '抽查 6 张含观察清单全部字段（10 旧列 + protocol/duration/distance/breeding_code）与详情一致；#8 raw 2000/0；#24 raw 仍有 TL-042；breedingCode 原码保留', async () => {
  const raw = await rawExport(); const list = await get('/api/surveys'); need(list, 200, 'GET surveys'); const withObs = list.json.surveys.filter((s) => s.observationCount > 0);
  const picks = [withObs[0], withObs[Math.floor(withObs.length / 4)], withObs[Math.floor(withObs.length / 2)], withObs[Math.floor((withObs.length * 3) / 4)], withObs[withObs.length - 1], withObs.find((s) => s.id === 8)].filter(Boolean);
  const seen = new Set();
  for (const p of picks) { if (seen.has(p.id)) continue; seen.add(p.id); const d = await detail(p.id); const rows = raw.objects.filter((o) => Number(o.survey_id) === p.id); assert(rows.length === d.observations.length, 'row count for #' + p.id); const obs = d.observations.slice().sort((a, b) => a.id - b.id);
    rows.forEach((r, i) => { const o = obs[i]; assert(r.station_code === d.survey.stationCode && r.survey_date === d.survey.surveyDate && r.status === d.survey.status && r.observer === d.survey.observer, 'survey cols for #' + p.id + ' row ' + i); assert(r.taxon_code === o.taxonCode && r.taxon_name === o.taxonName && r.individuals === String(o.individuals) && r.observation_note === o.note && r.survey_note === d.survey.notes, 'obs cols for #' + p.id + ' row ' + i); assert(r.protocol === (d.survey.protocol ?? '') && r.duration_minutes === (d.survey.durationMinutes === null ? '' : String(d.survey.durationMinutes)) && r.distance_meters === (d.survey.distanceMeters === null ? '' : String(d.survey.distanceMeters)) && r.breeding_code === (o.breedingCode ?? ''), 'new cols for #' + p.id + ' row ' + i); }); }
  const legacy = raw.objects.filter((o) => Number(o.survey_id) === 8); assert(legacy.length > 0 && legacy.every((o) => o.protocol === 'traveling' && o.duration_minutes === '2000' && o.distance_meters === '0'), '#8 legacy raw values');
  assert(raw.objects.some((o) => Number(o.survey_id) === 24 && o.taxon_code === 'TL-042'), '#24 TL-042 raw row preserved');
  assert(raw.objects.some((o) => o.breeding_code === 'P1') && raw.objects.some((o) => o.breeding_code === 'C2'), 'raw preserves P1/C2 codes');
  return 'sampled ' + seen.size + ' surveys, all 14 cols match API; legacy #8 and #24 preserved';
});
clause('C26', 'raw', 'RFC 4180 逗号/引号/换行转义往返', 'TASK.md 第105行', '新建草稿含逗号、双引号、换行的 survey notes 与 observation note，raw.csv 解析后可精确还原；草稿行仍在；breeding_code 原码 P1 保留', async () => {
  const surveyNote = '含逗号,引号"与\n换行'; const obsNote = '观察,备注"甲"\n次行';
  const s = await mkSurvey({ surveyDate: '2026-06-07', notes: surveyNote }); await addObs(s.id, { taxonCode: 'TL-001', individuals: 2, breedingCode: 'P1', note: obsNote });
  const raw = await rawExport(); const row = raw.objects.find((o) => Number(o.survey_id) === s.id); assert(row, 'quoted row present'); assert(row.status === 'draft' && row.survey_note === surveyNote && row.observation_note === obsNote && row.breeding_code === 'P1', 'quoted round-trip');
  return 'quoted fields round-trip; draft row retained';
});


// A7. Scale / performance (applicable performance requirement).
clause('C27', 'performance', '规模数据年报正确性与宽松时延上界', 'TASK.md 第25、89-91行；rubric 性能口径', '通过 HTTP 新建 80 个已提交清单 ×4 观察（2028）；annual 三次均等于 raw.csv oracle；每次耗时 < 15000ms；annual.csv 7 行与 JSON 一致', async () => {
  const taxa = ['TL-001', 'TL-002', 'TL-003', 'TL-004', 'TL-005', 'TL-006', 'TL-007', 'TL-008', 'TL-009']; const breeding = [null, 'P1', 'R1', 'C1'];
  for (let i = 0; i < 80; i += 1) { const traveling = i % 2 === 1; const s = await mkSurvey({ stationCode: STATIONS[i % 6], surveyDate: '2028-' + String((i % 12) + 1).padStart(2, '0') + '-' + String((i % 27) + 1).padStart(2, '0'), protocol: traveling ? 'traveling' : 'stationary', durationMinutes: 60 + (i % 30), distanceMeters: traveling ? 500 + i * 10 : null, notes: 'scale ' + i }); for (let j = 0; j < 4; j += 1) await addObs(s.id, { taxonCode: taxa[(i + j) % taxa.length], individuals: 1 + ((i + j) % 5), breedingCode: breeding[(i + j) % 4], note: '' }); await submit(s.id); }
  const exp = await oracleYear(2028); const times = []; let last = null;
  for (let i = 0; i < 3; i += 1) { const t0 = performance.now(); const r = await get('/api/annual?year=2028'); const ms = Math.round(performance.now() - t0); need(r, 200, 'annual 2028 run ' + (i + 1)); deepEqual(r.json, exp, 'annual 2028 oracle run ' + (i + 1)); times.push(ms); last = r; }
  const maxMs = Math.max(...times); assert(maxMs < 15000, 'annual latency ' + maxMs + 'ms >= 15000ms ceiling');
  const csvRes = await get('/api/annual.csv?year=2028'); need(csvRes, 200, 'annual.csv 2028'); const parsed = parseCsv(csvRes.text); deepEqual(parsed.rows, annualCsvRows(exp), 'annual.csv 2028 rows');
  const list = await get('/api/surveys?status=submitted&from=2028-01-01&to=2028-12-31'); need(list, 200, '2028 list'); assert(list.json.surveys.length === 80 && list.json.surveys.reduce((a, s) => a + s.observationCount, 0) === 320, '80 surveys / 320 obs');
  return 'surveys=80 obs=320 annualMs=' + times.join('/') + ' (ceiling 15000) species=' + last.json.overall.speciesCount + ' oracle match';
});

// A8. Brand-new data & restart persistence.
clause('C28', 'persistence', '新提交 2029 数据进入年报并在服务重启后持久化', 'TASK.md 第30、89、106行', '新建并提交 2029 清单（S02 traveling 80/1800，TL-001 P1）；重启 next start 后详情/raw 行/2029 年报逐字节不变且等于 oracle；其他年份不受影响', async () => {
  const s = await mkSurvey({ stationCode: 'S02', surveyDate: '2029-03-03', protocol: 'traveling', durationMinutes: 80, distanceMeters: 1800, notes: 'restart-persist' }); await addObs(s.id, { taxonCode: 'TL-001', individuals: 4, breedingCode: 'P1', note: '重启前' }); await submit(s.id);
  const before = await detail(s.id); const annualBefore = await get('/api/annual?year=2029'); need(annualBefore, 200, 'annual 2029 before'); const exp = await oracleYear(2029); deepEqual(annualBefore.json, exp, 'oracle 2029 before restart');
  const rawBefore = await rawExport(); assert(rawBefore.objects.some((o) => Number(o.survey_id) === s.id && o.breeding_code === 'P1' && o.status === 'submitted'), 'raw row before restart');
  await restartServer();
  const after = await detail(s.id); assert(after.survey.status === 'submitted' && after.survey.notes === 'restart-persist' && after.survey.durationMinutes === 80 && after.survey.distanceMeters === 1800 && after.observations.length === 1 && after.observations[0].breedingCode === 'P1' && after.survey.effortStatus === 'valid', 'detail after restart');
  deepEqual({ s: before.survey.status, o: before.observations.map((x) => x.taxonCode) }, { s: after.survey.status, o: after.observations.map((x) => x.taxonCode) }, 'before/after snapshot');
  const rawAfter = await rawExport(); assert(rawAfter.objects.some((o) => Number(o.survey_id) === s.id && o.breeding_code === 'P1'), 'raw after restart');
  const annualAfter = await get('/api/annual?year=2029'); need(annualAfter, 200, 'annual 2029 after'); assert(annualAfter.text === annualBefore.text, 'annual JSON byte-identical across restart'); deepEqual(annualAfter.json, await oracleYear(2029), 'oracle after restart');
  return 'surveyId=' + s.id + ' annual 2029 unchanged across restart; raw persists';
});

// A9. In-place migration of a v1 database + idempotency (gap observed in the official suite).
clause('C29', 'migration', '旧 v1 库就地迁移：数据一行不丢、新规则生效、连续第二次 db:migrate 幂等', 'TASK.md 第25、36、122-123行', '以 initial 的 db:reset 生成 v1 库（24 清单/96 观察）→ 候选 db:migrate → HTTP 观察 24 清单（20 提交/4 草稿）、96 观察 raw 行、#5/#7/#8 legacy-incomplete 原值保留、#24 TL-042 保留、12 分类含子种、新规则在迁移库生效（缺强度 422 EFFORT_INVALID、TL-042 422 TAXON_RETIRED、TL-042A+C1 可提交得到年报计入）；再执行一次 db:migrate 退出 0 且迁移后数据与年报不变（幂等）', async () => {
  await stopServer();
  const migDir = path.join(dataRoot, 'migration-data'); fs.rmSync(migDir, { recursive: true, force: true });
  runPnpmScript(initialDir, 'db:reset', { TL_DATA_DIR: migDir }, 'initial db:reset (v1 fixture)');
  runPnpmScript(appDir, 'db:migrate', { TL_DATA_DIR: migDir }, 'candidate db:migrate (1st)');
  dataDir = migDir; await startServer(dataDir);
  const list = await get('/api/surveys'); need(list, 200, 'surveys after migrate'); const sv = list.json.surveys;
  assert(sv.length === 24, '24 surveys after migration, got ' + sv.length); assert(sv.filter((s) => s.status === 'submitted').length === 20 && sv.filter((s) => s.status === 'draft').length === 4, '20 submitted + 4 draft');
  const raw = await rawExport(); assert(raw.rows.length === 96, '96 raw rows after migration, got ' + raw.rows.length);
  const s5 = await detail(5); assert(s5.survey.effortStatus === 'legacy-incomplete' && s5.survey.durationMinutes === 120 && s5.survey.distanceMeters === 3100, '#5 preserved legacy values');
  const s8 = await detail(8); assert(s8.survey.effortStatus === 'legacy-incomplete' && s8.survey.durationMinutes === 2000 && s8.survey.distanceMeters === 0, '#8 preserved legacy values');
  const s24 = await detail(24); assert(s24.survey.status === 'submitted' && s24.observations.some((o) => o.taxonCode === 'TL-042'), '#24 keeps TL-042 submitted');
  const taxa = await get('/api/taxa'); need(taxa, 200, 'taxa after migrate'); assert(taxa.json.taxa.length === 12, '12 taxa after migration');
  const ann2026Before = await get('/api/annual?year=2026'); need(ann2026Before, 200, 'annual 2026 migrated'); const oracleMigrated = await oracleYear(2026); deepEqual(ann2026Before.json, oracleMigrated, 'migrated 2026 annual must equal raw.csv oracle');
  const ns = await post('/api/surveys', { stationCode: 'S01', surveyDate: '2026-11-01', notes: 'post migration' }); need(ns, 201, 'migrated new draft'); const nid = ns.json.survey.id;
  needErr(await post('/api/surveys/' + nid + '/submit'), 422, 'EFFORT_INVALID', ['protocol', 'durationMinutes'], 'new rules effort on migrated db');
  needErr(await post('/api/surveys/' + nid + '/observations', { taxonCode: 'TL-042', individuals: 1 }), 422, 'TAXON_RETIRED', ['taxonCode'], 'new rules taxon on migrated db');
  needErr(await post('/api/surveys/' + nid + '/observations', { taxonCode: 'TL-042A', individuals: 1, breedingCode: 'C9' }), 422, 'BAD_BREEDING_CODE', ['breedingCode'], 'new rules breeding on migrated db');
  await addObs(nid, { taxonCode: 'TL-042A', individuals: 2, breedingCode: 'C1' }); need(await patch('/api/surveys/' + nid, { protocol: 'stationary', durationMinutes: 75, distanceMeters: null }), 200, 'patch migrated draft'); await submit(nid);
  const annAfterNew = await get('/api/annual?year=2026'); need(annAfterNew, 200, 'annual after new submit'); deepEqual(annAfterNew.json, await oracleYear(2026), 'annual after new submit must equal oracle (new TL-042A C1 counted)'); assert(annAfterNew.json.overall.confirmed === oracleMigrated.overall.confirmed + 1, 'new TL-042A C1 adds one confirmed');
  await stopServer();
  const second = runPnpmScript(appDir, 'db:migrate', { TL_DATA_DIR: migDir }, 'candidate db:migrate (2nd, idempotency)');
  await startServer(dataDir);
  const list2 = await get('/api/surveys'); need(list2, 200, 'surveys after 2nd migrate'); assert(list2.json.surveys.length === 25, '25 surveys after idempotent re-run (24 migrated + 1 new)');
  const raw2 = await rawExport(); assert(raw2.rows.length === 97, '97 raw rows after idempotent re-run');
  const ann2 = await get('/api/annual?year=2026'); need(ann2, 200, 'annual after 2nd migrate'); assert(ann2.text === annAfterNew.text, 'annual unchanged by 2nd db:migrate');
  const taxa2 = await get('/api/taxa'); need(taxa2, 200, 'taxa after 2nd'); assert(taxa2.json.taxa.length === 12, '12 taxa still after 2nd migrate');
  return 'migrated: 24 surveys / 96 obs preserved; new rules active; 2nd db:migrate idempotent (overall=' + JSON.stringify(ann2.json.overall) + ')';
});

// A10. UI / interaction at 390px (CHANGES/04 + page contract).
clause('C30', 'ui', '390px 窄屏交互主流程与新物种下拉', 'TASK.md 第110-118行；CHANGES/04 页面契约', '390px 下 /surveys 无横向溢出；筛选 S03+submitted 生效；新建 traveling 草稿出现路程输入、stationary 隐藏；改期 2026-10-31→2026-11-01 后下拉由 TL-042 变为 TL-042A/B（无需保存）；保存、加 C1 观察、提交成功；详情页无横向溢出', async () => {
  const b = await getBrowser(); const ctx2 = await b.newContext({ viewport: { width: 390, height: 844 }, locale: 'zh-CN' }); const page = await ctx2.newPage(); page.setDefaultTimeout(20000);
  try {
    await page.goto(baseUrl + '/surveys', { waitUntil: 'domcontentloaded' }); await page.waitForSelector('[data-testid="survey-row"]'); assert((await overflow(page)) <= 1, '/surveys overflows horizontally at 390px');
    await page.selectOption('#filter-station', 'S03'); await page.selectOption('#filter-status', 'submitted'); await page.click('[data-testid="filter-submit"]'); await page.waitForURL(/station=S03/); await page.waitForSelector('[data-testid="survey-row"]');
    const rows = await page.$$eval('[data-testid="survey-row"]', (els) => els.map((e) => [e.getAttribute('data-station'), e.getAttribute('data-status')])); assert(rows.length >= 1 && rows.every((r) => r[0] === 'S03' && r[1] === 'submitted'), 'filter rows S03/submitted');
    await page.goto(baseUrl + '/surveys/new', { waitUntil: 'domcontentloaded' }); await page.waitForSelector('[data-testid="survey-date"]');
    await page.fill('[data-testid="survey-date"]', '2026-10-31'); await page.selectOption('[data-testid="protocol"]', 'stationary'); assert((await page.locator('[data-testid="distance-meters"]').count()) === 0, 'stationary hides distance');
    await page.selectOption('[data-testid="protocol"]', 'traveling'); await page.waitForSelector('[data-testid="distance-meters"]'); await page.fill('[data-testid="duration-minutes"]', '90'); await page.fill('[data-testid="distance-meters"]', '1500'); await page.fill('[data-testid="survey-notes"]', 'ui-390');
    await page.click('[data-testid="save-survey"]'); await page.waitForURL(/\/surveys\/\d+$/); const id = Number(page.url().match(/\/surveys\/(\d+)$/)[1]); await page.waitForSelector('[data-testid="observation-taxon"]');
    const pre = await page.$$eval('[data-testid="observation-taxon"] option', (os) => os.map((o) => o.value)); assert(pre.includes('TL-042') && !pre.includes('TL-042A') && !pre.includes('TL-042B'), 'pre-split dropdown options');
    await page.fill('[data-testid="survey-date"]', '2026-11-01');
    await page.waitForFunction(() => { const s = document.querySelector('[data-testid="observation-taxon"]'); if (!s) return false; const v = Array.from(s.options).map((o) => o.value); return v.includes('TL-042A') && v.includes('TL-042B') && !v.includes('TL-042'); }, null, { timeout: 20000 });
    await Promise.all([page.waitForResponse((r) => r.url().endsWith('/api/surveys/' + id) && r.request().method() === 'PATCH'), page.click('[data-testid="save-effort"]')]);
    await page.selectOption('[data-testid="observation-taxon"]', 'TL-042A'); await page.fill('[data-testid="observation-individuals"]', '2'); await page.selectOption('[data-testid="observation-breeding"]', 'C1'); await page.click('[data-testid="add-observation"]');
    await page.waitForSelector('[data-testid="observation-row"][data-taxon="TL-042A"][data-breeding-code="C1"]', { timeout: 20000 });
    await Promise.all([page.waitForResponse((r) => r.url().endsWith('/api/surveys/' + id + '/submit') && r.request().method() === 'POST'), page.click('[data-testid="submit-survey"]')]);
    await page.waitForFunction(() => (document.querySelector('[data-testid="survey-status"]')?.textContent ?? '').includes('已提交'), null, { timeout: 20000 });
    assert((await overflow(page)) <= 1, 'detail overflows horizontally at 390px');
    const d = await detail(id); assert(d.survey.status === 'submitted' && d.observations.some((o) => o.taxonCode === 'TL-042A' && o.breedingCode === 'C1'), 'API state after UI flow');
    return 'surveyId=' + id + ' narrow=390 flow ok; no overflow on list/detail';
  } finally { await ctx2.close(); }
});
clause('C31', 'ui', '提交错误提示 + /annual 390px 无横向溢出 + /taxa/TL-042 子种链接', 'TASK.md 第115-118行', '草稿 2026-10-31 含 TL-042 改期 2026-11-05 后页面点击提交：form-error 显示 TAXON_RETIRED 且仍草稿；/annual?year=2027 390px 无横向溢出、6 站点行、data-year=2027；/taxa/TL-042 显示“未细分”与 2 个 child-taxon-link 指向 TL-042A/B', async () => {
  const b = await getBrowser(); const ctx2 = await b.newContext({ viewport: { width: 390, height: 844 }, locale: 'zh-CN' }); const page = await ctx2.newPage(); page.setDefaultTimeout(20000);
  try {
    const s = await mkSurvey({ surveyDate: '2026-10-31' }); await addObs(s.id, { taxonCode: 'TL-042', individuals: 1 }); need(await patch('/api/surveys/' + s.id, { surveyDate: '2026-11-05' }), 200, 'reschedule for UI error');
    await page.goto(baseUrl + '/surveys/' + s.id, { waitUntil: 'domcontentloaded' }); await page.waitForSelector('[data-testid="submit-survey"]'); await page.waitForLoadState('networkidle'); await page.click('[data-testid="submit-survey"]'); await page.waitForSelector('[data-testid="form-error"]');
    const errText = (await page.textContent('[data-testid="form-error"]')) ?? ''; assert(errText.includes('TAXON_RETIRED'), 'form-error should show TAXON_RETIRED, got: ' + errText.slice(0, 160)); assert((await detail(s.id)).survey.status === 'draft', 'stays draft after rejected submit');
    await page.goto(baseUrl + '/annual?year=2027', { waitUntil: 'domcontentloaded' }); await page.waitForSelector('[data-testid="annual-overall"]');
    assert((await page.getAttribute('[data-testid="annual-overall"]', 'data-year')) === '2027', 'annual data-year 2027'); assert((await page.locator('[data-testid="annual-station-row"]').count()) === 6, 'annual 6 station rows');
    const ov = await overflow(page); assert(ov <= 1, '/annual overflows horizontally at 390px by ' + ov + 'px');
    assert(((await page.getAttribute('[data-testid="annual-csv"]', 'href')) ?? '').includes('year=2027'), 'annual CSV link keeps year'); assert(((await page.getAttribute('[data-testid="raw-csv"]', 'href')) ?? '').includes('/api/export/raw.csv'), 'raw CSV link');
    await page.goto(baseUrl + '/taxa/TL-042', { waitUntil: 'domcontentloaded' }); const body = (await page.textContent('body')) ?? ''; assert(body.includes('未细分'), 'taxa/TL-042 mentions 未细分');
    const hrefs = await page.$$eval('[data-testid="child-taxon-link"]', (els) => els.map((e) => e.getAttribute('href'))); assert(hrefs.length === 2 && hrefs.includes('/taxa/TL-042A') && hrefs.includes('/taxa/TL-042B'), 'two child links TL-042A/B, got ' + JSON.stringify(hrefs));
    return 'TAXON_RETIRED form-error + draft kept; /annual 390px overflow=' + ov + '; 6 rows; 2 child links';
  } finally { await ctx2.close(); }
});


// ---- Runner ----
async function main() {
  const startedAt = new Date().toISOString();
  const label = appLabel();
  const selected = only ? clauses.filter((c) => only.includes(c.id) || only.includes(c.area)) : clauses;
  if (selected.length === 0) { console.error('[review] no matching clauses'); process.exit(2); }
  const env = { node: process.version, platform: process.platform + ' ' + process.arch, appDir: label, only: only ?? null };
  const report = { schema: REVIEW_SCHEMA, app: label, reviewType: 'independent-contract-review', executedBy: 'ai-review-agent', humanSignOff: false, humanSignOffNote: '本次复核由 AI 复核代理按 TASK.md/CHANGES 契约独立执行，未取得人类签核，未补造任何签名。', startedAt, finishedAt: null, environment: env, summary: null, areas: [], clauses: [] };
  const writeReport = (extra) => {
    const finishedAt = new Date().toISOString();
    const results = report.clauses; const passed = results.filter((r) => r.status === 'pass').length; const failed = results.filter((r) => r.status === 'fail').length; const skipped = results.filter((r) => r.status === 'skipped').length;
    const areas = {}; for (const r of results) { areas[r.area] = areas[r.area] || { total: 0, passed: 0, failed: 0, skipped: 0 }; areas[r.area].total += 1; areas[r.area][r.status] += 1; }
    report.finishedAt = finishedAt; report.areas = Object.keys(areas).map((a) => ({ area: a, ...areas[a] }));
    report.summary = { exitCode: failed > 0 ? 1 : 0, total: results.length, passed, failed, skipped, ...(extra ?? {}) };
    if (outPath) { fs.mkdirSync(path.dirname(outPath), { recursive: true }); fs.writeFileSync(outPath, JSON.stringify(report, null, 2) + '\n'); }
    console.log('[review] ' + label + ': total=' + results.length + ' pass=' + passed + ' fail=' + failed + ' skipped=' + skipped + (outPath ? ' -> ' + outPath : ''));
    for (const r of results) if (r.status !== 'pass') console.log('[review] FAIL ' + r.id + ' ' + r.title + ': ' + String(r.error ?? '').slice(0, 700));
    return failed > 0 ? 1 : 0;
  };
  // Prepare isolated data dir and server.
  fs.mkdirSync(path.join(root, 'node_modules'), { recursive: true });
  dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'tideline-review-' + label.replace(/[^a-z0-9]/gi, '-') + '-'));
  dataDir = path.join(dataRoot, 'app-data'); fs.mkdirSync(dataDir, { recursive: true });
  try {
    runPnpmScript(appDir, 'db:reset', { TL_DATA_DIR: dataDir }, label + ' db:reset');
    await startServer(dataDir);
  } catch (e) {
    console.error('[review] SETUP FAILED: ' + (e.message ?? e)); report.clauses.push({ id: 'SETUP', area: 'setup', title: '环境准备', source: 'n/a', expected: 'db:reset 与 next start 成功', status: 'fail', durationMs: 0, actual: null, error: String(e.message ?? e) });
    if (outPath) { fs.mkdirSync(path.dirname(outPath), { recursive: true }); report.summary = { exitCode: 2, total: 1, passed: 0, failed: 1, skipped: 0, setupFailed: true }; report.finishedAt = new Date().toISOString(); fs.writeFileSync(outPath, JSON.stringify(report, null, 2) + '\n'); }
    await stopServer(); await closeBrowser(); process.exit(2);
  }
  for (const c of selected) {
    const t0 = Date.now(); const rec = { id: c.id, area: c.area, title: c.title, source: c.source, expected: c.expected, status: 'fail', durationMs: 0, actual: null, error: null };
    try { rec.actual = await c.run(); rec.status = 'pass'; } catch (e) { rec.error = String(e && e.stack ? e.stack.split('\n').slice(0, 4).join(' | ') : e).slice(0, 1800); }
    rec.durationMs = Date.now() - t0; report.clauses.push(rec); console.log('[review] ' + (rec.status === 'pass' ? 'PASS ' : 'FAIL ') + c.id + ' ' + c.title + ' (' + rec.durationMs + 'ms)' + (rec.status === 'pass' ? ' :: ' + String(rec.actual).slice(0, 260) : ''));
  }
  await stopServer(); await closeBrowser();
  try { fs.rmSync(dataRoot, { recursive: true, force: true }); } catch { /* ignore */ }
  process.exit(writeReport());
}
main().catch((e) => { console.error('[review] fatal: ' + (e && e.stack ? e.stack : e)); process.exit(1); });
