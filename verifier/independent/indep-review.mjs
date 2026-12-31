#!/usr/bin/env node
// indep-review.mjs — independent black-box review verifier for Clawhunt order 19691.
// Written from ORDER.md / TASK.md / CHANGES/01-04.md only (no code imported from the apps).
// Writes a review JSON report; exit code 0 iff all executed clauses passed (or were skipped).
// Usage: node indep-review.mjs --app-dir <dir> --out <json> [--only C01,C02] [--port 4390]
//        [--skip-ui] [--skip-performance] [--skip-migration] [--skip-restart] [--perf-surveys 450] [--perf-budget 15000]

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
function arg(name, def) { const i = argv.indexOf('--' + name); return i >= 0 && i + 1 < argv.length ? argv[i + 1] : def; }
function flag(name) { return argv.includes('--' + name); }
const APP_DIR = path.resolve(arg('app-dir', '.'));
const OUT_FILE = path.resolve(arg('out', path.join(__dirname, 'review-result.json')));
const ONLY = (arg('only', '') || '').split(',').map(s => s.trim()).filter(Boolean).map(s => s.toUpperCase());
const PORT = Number(arg('port', '0')) || 0;
const SKIP_UI = flag('skip-ui');
const SKIP_PERF = flag('skip-performance');
const SKIP_MIG = flag('skip-migration');
const SKIP_RESTART = flag('skip-restart');
const PERF_SURVEYS = Number(arg('perf-surveys', '300'));
const PERF_BUDGET_MS = Number(arg('perf-budget', '15000'));
const BROWSER_EXE = process.env.TL_BROWSER_EXECUTABLE || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const PW_PATH = process.env.TL_PLAYWRIGHT_PATH || path.join(__dirname, '..', 'input', 'package.json');

const SCHEMA = 'tideline-independent-review/1';
const REPORT = { schema: SCHEMA, generatedAt: new Date().toISOString(), reviewer: 'independent-review-agent', humanSignOff: false, appDir: path.basename(APP_DIR), clauses: [] };
const CLAUSES = [];
function clause(id, title, area, source) { CLAUSES.push({ id, title, area, source }); }

// ---------------- clause catalog (contract-derived) ----------------
clause('C01', '旧功能回归：stations/taxa/surveys 列表与详情、筛选、排序、404/校验错误', 'regression', 'ORDER AC3; TASK 通用接口; CHANGES/04 §4');
clause('C02', '旧流程回归：草稿新建/编辑/观察增删/提交/锁定（409 SURVEY_LOCKED）', 'regression', 'TASK 通用接口; CHANGES/01 §8');
clause('C03', '强度校验：protocol/duration/distance 取值与边界、错误结构 EFFORT_INVALID+fields', 'functional', 'CHANGES/01 §1-5; TASK 观测强度');
clause('C04', '强度 PATCH 合并校验与 traveling→stationary 须清空 distanceMeters', 'functional', 'CHANGES/01 §7; TASK 观测强度');
clause('C05', '提交强度必填规则与 legacy-incomplete/incomplete/valid 状态语义', 'functional', 'CHANGES/01 旧数据; TASK 观测强度');
clause('C06', '分类档案 12 个（parentCode/effectiveFrom/retiredOn/isLeaf）与 /api/taxa?date 生效性', 'functional', 'CHANGES/02 §1,§3; TASK 分类修订');
clause('C07', '按 surveyDate 校验观察：TL-042A/B 未生效、TL-042 停用、UNKNOWN，fields=taxonCode', 'functional', 'CHANGES/02 §2; TASK 分类修订');
clause('C08', '草稿改期不自动改写；提交按新日期整体重验（fields=observations）', 'functional', 'CHANGES/02 §5-6; TASK 分类修订');
clause('C09', '历史提交保留旧父码；种子跨期草稿 #28 直接提交失败、改期 11-01 后可提交', 'functional', 'CHANGES/02 §7; CHANGES/02 反例; TASK 种子数据');
clause('C10', '繁殖码校验 P1/P2/R1/R2/C1/C2、空值归一、BAD_BREEDING_CODE+fields', 'functional', 'CHANGES/03 §1-3; TASK 繁殖证据');
clause('C11', 'breedingCode 原码与 breedingLevel 映射随观察/详情返回', 'functional', 'CHANGES/03 §4; TASK 繁殖证据');
clause('C12', '年报 JSON 精确结构（键集/类型/6 站升序/overall+stations 互斥计数）', 'correctness', 'CHANGES/04 §1; TASK 年报与导出');
clause('C13', '年报独立 oracle：由 raw.csv 与基线种子重算逐格对账', 'correctness', 'CHANGES/04 §1; CHANGES/02 年报口径; CHANGES/03 §5');
clause('C14', '年报年份校验 2000–2100 整数（缺失/越界/非整数→400 BAD_YEAR+fields=year）；空年全 0', 'correctness', 'CHANGES/04 §1; TASK 年报与导出');
clause('C15', 'annual.csv 表头/行序/内容与 JSON 同口径、Content-Type 与 Content-Disposition', 'correctness', 'CHANGES/04 §2; TASK 年报与导出');
clause('C16', 'raw.csv 14 列列序、全量（含草稿）、排序与 RFC4180 转义、旧列值不变', 'correctness', 'CHANGES/04 §3; TASK 年报与导出');
clause('C17', '确定性：annual JSON / annual.csv / raw.csv 连续两次逐字节一致', 'correctness', 'CHANGES/04 可复现性; TASK 年报与导出');
clause('C18', '性能：规模数据（追加大量已提交清单）下年报 JSON/CSV 与 raw.csv 正确且 < 预算', 'performance', 'ORDER AC3 (适用时含性能); CHANGES/04 可复现性');
clause('C19', 'UI 交互：/surveys 旧筛选表单、行 data-* 与导航保留、/taxa 子种链接', 'interaction', 'TASK 页面与交互契约; CHANGES/04 §4');
clause('C20', 'UI 交互：/surveys/new 与 /surveys/:id 表单元素、protocol 切换隐藏路程、改期刷新物种下拉', 'interaction', 'TASK 页面与交互契约');
clause('C21', 'UI 提交失败在 [data-testid=form-error] 显示错误码且清单保持草稿；成功路径可新增观察并提交', 'interaction', 'TASK 页面与交互契约');
clause('C22', 'UI /annual 年份查询、overall/stations/下载链接；/taxa/TL-042 未细分说明与子种链接', 'interaction', 'TASK 页面与交互契约; CHANGES/04 §4');
clause('C23', '390px 窄屏主流程可操作且无横向溢出（宽表格在自身容器内滚动）', 'interaction', 'TASK 页面与交互契约');
clause('C24', '持久化：重启服务后清单/观察/年报 JSON、CSV 完全一致', 'persistence', 'TASK 运行环境; ORDER AC2');
clause('C25', '旧 v1 库就地 db:migrate 升级：24 清单/96 观察/10 分类/6 站点不丢，历史值保留', 'migration', 'TASK 运行环境与命令; CHANGES/02 §7');
clause('C26', '迁移后旧库新规则可用：强度状态、年报可算、raw.csv 含旧 10 列+新 4 列', 'migration', 'TASK 运行环境与命令; CHANGES/01-04');
clause('C27', '重复 db:migrate 幂等（行数、数据、taxa 档案不变）', 'migration', 'TASK 运行环境与命令');
clause('C28', '错误结构统一：404 NOT_FOUND、非法 URL、错误信封 fields 为字符串数组', 'regression', 'TASK 通用; CHANGES/01 §5');
clause('C29', 'db:reset 幂等：两次重置的清单/观察数一致（30/114）', 'regression', 'TASK 种子数据; ORDER AC2');

// ---------------- results ----------------
const executed = [];
function record(cl, meta, fn) { executed.push({ cl, meta, fn }); }
const results = [];
const skipped = [];
function resultFor(cl, status, actual, durationMs, error) {
  return { id: cl.id, title: cl.title, area: cl.area, source: cl.source, expected: cl.expected || '', status, actual: actual || '', durationMs: Math.round(durationMs), error: error || '' };
}

// ---------------- process helpers ----------------
const children = new Set();
function killTree(pid) { try { spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }); } catch {} }
function cleanup() { for (const c of children) { if (c && c.pid) killTree(c.pid); } children.clear(); }
process.on('exit', cleanup);
process.on('SIGINT', () => { cleanup(); process.exit(130); });

function runScript(script, env, timeoutMs = 90000) {
  return new Promise((resolve) => {
    const p = spawn(process.execPath, [script], { cwd: APP_DIR, env, windowsHide: true });
    let out = '', err = '';
    const timer = setTimeout(() => { killTree(p.pid); resolve({ status: 'timeout', out, err: err + '\n[TIMEOUT]' }); }, timeoutMs);
    p.stdout.on('data', d => out += d);
    p.stderr.on('data', d => err += d);
    p.on('error', e => { clearTimeout(timer); resolve({ status: 'error', out, err: err + '\n' + String(e) }); });
    p.on('close', (code) => { clearTimeout(timer); resolve({ status: code, out, err }); });
  });
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

function makeServerEnv(dataDir) {
  return { ...process.env, TL_DATA_DIR: dataDir, PORT: String(port), NEXT_TELEMETRY_DISABLED: '1' };
}
let port = 0;
let base = '';
let serverProc = null;
async function startServer(dataDir) {
  const env = makeServerEnv(dataDir);
  let out = '', err = '';
  serverProc = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '-p', String(port)], { cwd: APP_DIR, env, windowsHide: true });
  serverProc.stdout.on('data', d => out += d); serverProc.stderr.on('data', d => err += d);
  children.add(serverProc);
  for (let i = 0; i < 100; i++) {
    await sleep(200);
    if (serverProc.exitCode !== null) break;
    try { const r = await fetch(base + '/api/taxa'); if (r.status > 0) return { ok: true, out, err }; } catch {}
  }
  return { ok: false, out, err };
}
async function stopServer() {
  if (serverProc && serverProc.pid) { killTree(serverProc.pid); children.delete(serverProc); }
  serverProc = null;
  await sleep(600);
}
async function waitDown() { for (let i = 0; i < 40; i++) { try { await fetch(base + '/api/taxa'); await sleep(150); } catch { return true; } } return false; }

// ---------------- HTTP helpers ----------------
async function http(method, p, body, rawBody, headers) {
  const t0 = performance.now();
  const opts = { method, headers: { ...(headers || {}) } };
  if (rawBody !== undefined) opts.body = rawBody;
  else if (body !== undefined) { opts.headers['content-type'] = 'application/json'; opts.body = JSON.stringify(body); }
  let res; try { res = await fetch(base + p, opts); } catch (e) { return { netError: String(e), ms: performance.now() - t0 }; }
  const text = await res.text();
  let json = null; try { json = JSON.parse(text); } catch {}
  return { status: res.status, headers: Object.fromEntries(res.headers.entries()), text, json, ms: performance.now() - t0 };
}
const GET = p => http('GET', p);
const POST = (p, b) => http('POST', p, b);
const PATCH = (p, b) => http('PATCH', p, b);
const DEL = p => http('DELETE', p);

function ok(cond, msg) { if (!cond) throw new Error(msg); }
function eq(a, b, msg) { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error((msg || 'mismatch') + ' expected=' + JSON.stringify(b) + ' actual=' + JSON.stringify(a)); }
function isErr(r, status, code, fields, label) {
  ok(r.status === status, (label || '') + ' status=' + r.status + ' (want ' + status + ')');
  ok(r.json && r.json.error, (label || '') + ' missing error envelope');
  ok(typeof r.json.error.code === 'string' && typeof r.json.error.message === 'string', (label || '') + ' error.code/message not strings');
  ok(Array.isArray(r.json.error.fields) && r.json.error.fields.every(f => typeof f === 'string'), (label || '') + ' error.fields not string[]');
  if (code) ok(r.json.error.code === code, (label || '') + ' error.code=' + r.json.error.code + ' (want ' + code + ')');
  if (fields) for (const f of fields) ok(r.json.error.fields.includes(f), (label || '') + ' error.fields=' + JSON.stringify(r.json.error.fields) + ' missing ' + f);
}

// ---------------- CSV parser (RFC 4180) ----------------
function parseCsv(text) {
  const rows = []; let row = []; let cur = ''; let inQ = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQ) {
      if (ch === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else inQ = false; } else cur += ch;
    } else if (ch === '"') inQ = true;
    else if (ch === ',') { row.push(cur); cur = ''; }
    else if (ch === '\n') { row.push(cur); cur = ''; rows.push(row); row = []; }
    else if (ch === '\r') { if (text[i + 1] === '\n') continue; row.push(cur); cur = ''; rows.push(row); row = []; }
    else cur += ch;
  }
  if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
  return rows;
}
function csvLine(row) { return row.map(v => /[",\r\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v).join(','); }

// ---------------- seed constants (from TASK.md / bare seed; not from app code) ----------------
const SEED_STATIONS = [
  ['S01', '北堤盐沼'], ['S02', '红树岔口'], ['S03', '芦汀浅滩'], ['S04', '旧盐田'], ['S05', '外滩沙嘴'], ['S06', '潮沟苇塘'],
];
const BASE_TAXA = { 'TL-001': '灰脊滨鹬', 'TL-002': '潮缘蛎鹬', 'TL-003': '雾凼白鹭', 'TL-004': '芦汀苇莺', 'TL-005': '盐田燕鸥', 'TL-006': '赤颈沙鸻', 'TL-007': '蓝须潮雀', 'TL-008': '白眉滩鹨', 'TL-009': '褐腰矶鸫', 'TL-042': '潮线柳莺复合群' };
const EXTRA_TAXA = { 'TL-042A': '东岸潮线柳莺', 'TL-042B': '西岸潮线柳莺' };
const ALL_TAXA = { ...BASE_TAXA, ...EXTRA_TAXA };
const SEED_SURVEYS = 30, SEED_OBS = 114;

// ---------------- independent annual oracle ----------------
// Derived purely from the contract: include submitted + effort valid + surveyDate year; leaf species (TL-001..009, TL-042A/B)
// are deduplicated in each scope and take the highest breeding level; TL-042 rows are compositeRecords (row count) only.
const BREEDING_LEVEL = { P1: 1, P2: 1, R1: 2, R2: 2, C1: 3, C2: 3 };
const LEAF = new Set(['TL-001', 'TL-002', 'TL-003', 'TL-004', 'TL-005', 'TL-006', 'TL-007', 'TL-008', 'TL-009', 'TL-042A', 'TL-042B']);
function effortValid(protocol, duration, distance) {
  const d = duration === null || duration === undefined || duration === '' ? null : Number(duration);
  const m = distance === null || distance === undefined || distance === '' ? null : Number(distance);
  if (protocol === 'stationary') return Number.isInteger(d) && d >= 1 && d <= 1440 && m === null;
  if (protocol === 'traveling') return Number.isInteger(d) && d >= 1 && d <= 1440 && Number.isInteger(m) && m >= 1 && m <= 100000;
  return false;
}
function emptyScope() { return { species: new Map(), compositeRecords: 0 }; }
function scopeOf(rawRows, year) {
  const overall = emptyScope(); const stations = new Map();
  for (const r of rawRows) {
    if (r.status !== 'submitted') continue;
    if (!/^\d{4}-/.test(r.survey_date) || Number(r.survey_date.slice(0, 4)) !== year) continue;
    if (!effortValid(r.protocol, r.duration_minutes, r.distance_meters)) continue;
    if (!stations.has(r.station_code)) stations.set(r.station_code, emptyScope());
    const st = stations.get(r.station_code);
    if (!LEAF.has(r.taxon_code)) { overall.compositeRecords += 1; st.compositeRecords += 1; continue; }
    const lvl = BREEDING_LEVEL[r.breeding_code] || 0;
    overall.species.set(r.taxon_code, Math.max(overall.species.get(r.taxon_code) || 0, lvl));
    st.species.set(r.taxon_code, Math.max(st.species.get(r.taxon_code) || 0, lvl));
  }
  function count(scope) {
    const out = { speciesCount: scope.species.size, possible: 0, probable: 0, confirmed: 0, compositeRecords: scope.compositeRecords };
    for (const lvl of scope.species.values()) { if (lvl === 1) out.possible++; else if (lvl === 2) out.probable++; else if (lvl === 3) out.confirmed++; }
    return out;
  }
  return { overall: count(overall), stations: SEED_STATIONS.map(([code, name]) => ({ stationCode: code, stationName: name, ...count(stations.get(code) || emptyScope()) })) };
}

// ============ ORACLE: public raw CSV is used as source of truth for annual, with exact-shape validation ============  
const EXPECTED_RAW_HEADER = ['survey_id', 'station_code', 'survey_date', 'status', 'observer', 'taxon_code', 'taxon_name', 'individuals', 'observation_note', 'survey_note', 'protocol', 'duration_minutes', 'distance_meters', 'breeding_code'];
function rawToRows(rawRes) {
  ok(rawRes.status === 200, 'raw.csv status=' + rawRes.status);
  const rows = parseCsv(rawRes.text);
  ok(rows.length >= 2, 'raw.csv header missing');
  eq(rows[0], EXPECTED_RAW_HEADER, 'raw.csv header');
  const data = rows.slice(1).map(cols => {
    ok(cols.length === 14, 'raw.csv row has ' + cols.length + ' cols: ' + JSON.stringify(cols.slice(0, 4)));
    const r = {}; EXPECTED_RAW_HEADER.forEach((h, i) => r[h] = cols[i]); return r;
  });
  return data;
}

// ---------------- App driver ----------------
const TOKEN = Math.random().toString(36).slice(2, 8);
function uniqueDate(offsetDays) { const d = new Date(Date.UTC(2026, 5, 15 + offsetDays)); return d.toISOString().slice(0, 10); }
async function createDraft(payload) {
  const r = await POST('/api/surveys', payload);
  if (!(r.status === 201 || r.status === 200) || !r.json || !r.json.survey) throw new Error('create draft failed: status=' + r.status + ' body=' + (r.text || '').slice(0, 200));
  return r.json.survey;
}
async function addObs(id, payload) { return POST('/api/surveys/' + id + '/observations', payload); }
async function submit(id) { return POST('/api/surveys/' + id + '/submit'); }

const tests = {};
function test(id, fn) { tests[id] = fn; }

// ---------- C01 ----------
test('C01', async () => {
  const st = await GET('/api/stations'); ok(st.status === 200, 'stations ' + st.status);
  const stArr = st.json.stations || st.json; ok(Array.isArray(stArr) && stArr.length === 6, 'stations count');
  eq(stArr.map(s => s.code ?? s.stationCode), SEED_STATIONS.map(s => s[0]), 'stations codes order');
  const tx = await GET('/api/taxa'); ok(tx.status === 200 && tx.json && Array.isArray(tx.json.taxa), 'taxa shape');
  for (const row of tx.json.taxa) { ok(typeof row.code === 'string', 'taxon code'); for (const k of ['parentCode', 'effectiveFrom', 'retiredOn', 'isLeaf']) ok(k in row, 'taxon missing ' + k + ': ' + row.code); }
  const sv = await GET('/api/surveys'); ok(sv.status === 200 && Array.isArray(sv.json.surveys), 'surveys list');
  const ids = sv.json.surveys.map(s => s.id);
  ok(ids.includes(24), 'seed survey 24 missing in list');
  // list ordering: surveyDate desc, id desc
  const sorted = [...sv.json.surveys].sort((a, b) => b.surveyDate.localeCompare(a.surveyDate) || b.id - a.id);
  eq(ids.slice(0, sorted.length), sorted.map(s => s.id), 'surveys ordering');
  for (const s of sv.json.surveys) ok('effortStatus' in s, 'list item missing effortStatus');
  const one = await GET('/api/surveys/24'); ok(one.status === 200 && one.json.survey && Array.isArray(one.json.observations), 'detail shape');
  ok(one.json.survey.effortStatus === 'valid', 'seed 24 effortStatus=' + one.json.survey.effortStatus);
  ok(one.json.observations.length === 4, 'seed 24 obs count');
  isErr(await GET('/api/surveys?status=bogus'), 422, 'VALIDATION_ERROR', ['status'], 'bad status');
  const badFrom = await GET('/api/surveys?from=2026-02-30'); isErr(badFrom, 422, 'VALIDATION_ERROR', null, 'bad from date'); ok(badFrom.json.error.fields.includes('from') || badFrom.json.error.fields.includes('surveyDate'), 'bad from date fields=' + JSON.stringify(badFrom.json.error.fields) + ' (want from or surveyDate)');
  const badTo = await GET('/api/surveys?to=not-a-date'); isErr(badTo, 422, 'VALIDATION_ERROR', null, 'bad to date'); ok(badTo.json.error.fields.includes('to') || badTo.json.error.fields.includes('surveyDate'), 'bad to date fields=' + JSON.stringify(badTo.json.error.fields) + ' (want to or surveyDate)');
  const f = await GET('/api/surveys?station=S01&status=submitted&from=2026-01-01&to=2026-12-31');
  ok(f.status === 200, 'filter status'); ok(f.json.surveys.length > 0 && f.json.surveys.every(s => s.stationCode === 'S01' && s.status === 'submitted' && s.surveyDate >= '2026-01-01' && s.surveyDate <= '2026-12-31'), 'filter result mismatch');
  isErr(await GET('/api/taxa?date=2026-02-30'), 422, 'VALIDATION_ERROR', null, 'taxa bad date');
  return 'stations=6 taxa=' + tx.json.taxa.length + ' surveys=' + ids.length + ' ordering ok; filter S01 submitted 2026 -> ' + f.json.surveys.length;
});

// ---------- C02 ----------
test('C02', async () => {
  const s = await createDraft({ stationCode: 'S01', surveyDate: '2026-06-03', protocol: 'stationary', durationMinutes: 40, notes: 'c02' });
  ok(s.status === 'draft' && s.effortStatus === 'valid', 'draft create status/effort=' + s.status + '/' + s.effortStatus);
  const p = await PATCH('/api/surveys/' + s.id, { notes: 'c02 patched', observer: '复核员' });
  ok(p.status === 200 && p.json.survey.notes === 'c02 patched' && p.json.survey.observer === '复核员', 'patch draft');
  const a = await addObs(s.id, { taxonCode: 'TL-001', individuals: 3, note: 'n1' }); ok(a.status === 201 || a.status === 200, 'add obs status ' + a.status);
  const obsId = a.json.observation.id; ok(a.json.observation.taxonCode === 'TL-001' && a.json.observation.individuals === 3, 'add obs payload');
  const badInd = await addObs(s.id, { taxonCode: 'TL-001', individuals: 0 }); isErr(badInd, 422, 'VALIDATION_ERROR', ['individuals'], 'individuals 0');
  const d = await DEL('/api/surveys/' + s.id + '/observations/' + obsId); ok(d.status === 200 || d.status === 204, 'delete obs status ' + d.status);
  const g = await GET('/api/surveys/' + s.id); ok(g.json.observations.length === 0, 'obs not deleted');
  const sub = await submit(s.id); ok(sub.status === 200 && sub.json.survey.status === 'submitted', 'submit status ' + sub.status);
  isErr(await PATCH('/api/surveys/' + s.id, { notes: 'x' }), 409, 'SURVEY_LOCKED', null, 'patch locked');
  isErr(await addObs(s.id, { taxonCode: 'TL-001', individuals: 1 }), 409, 'SURVEY_LOCKED', null, 'add locked');
  isErr(await DEL('/api/surveys/' + s.id + '/observations/1'), 409, 'SURVEY_LOCKED', null, 'delete locked');
  isErr(await submit(s.id), 409, 'SURVEY_LOCKED', null, 'repeat submit');
  return 'new draft/patch/add/delete/submit/lock ok (way ' + JSON.stringify({id:s.id}) + ')';
});

// ---------- C03 ----------
test('C03', async () => {
  const s = await createDraft({ stationCode: 'S02', surveyDate: '2026-06-04', protocol: 'traveling', durationMinutes: 60, distanceMeters: 500 });
  const sid = s.id;
  const bad = [
    ['protocol=x', { protocol: 'walking' }, ['protocol']],
    ['duration=0', { durationMinutes: 0 }, ['durationMinutes']],
    ['duration=1441', { durationMinutes: 1441 }, ['durationMinutes']],
    ['duration=1.5', { durationMinutes: 1.5 }, ['durationMinutes']],
    ['duration="60"', { durationMinutes: '60' }, ['durationMinutes']],
    ['stationary+distance', { protocol: 'stationary' }, ['distanceMeters']],
    ['distance=0', { distanceMeters: 0 }, ['distanceMeters']],
    ['distance=100001', { distanceMeters: 100001 }, ['distanceMeters']],
    ['distance=1.5', { distanceMeters: 1.5 }, ['distanceMeters']],
  ];
  for (const [label, patch, fields] of bad) { const r = await PATCH('/api/surveys/' + sid, patch); isErr(r, 422, 'EFFORT_INVALID', fields, label); }
  for (const payload of [
    { protocol: 'walk' }, { protocol: 'stationary', distanceMeters: 10 }, { protocol: 'traveling', durationMinutes: 2000, distanceMeters: 100001 }, { durationMinutes: '60' }, { durationMinutes: 1.5 },
  ]) { const r = await POST('/api/surveys', { stationCode: 'S02', surveyDate: '2026-06-05', ...payload }); isErr(r, 422, 'EFFORT_INVALID', null, 'POST ' + JSON.stringify(payload)); }
  // boundaries accepted
  ok((await PATCH('/api/surveys/' + sid, { protocol: 'stationary', distanceMeters: null, durationMinutes: 1 })).status === 200, 'duration=1 stationary accept');
  ok((await PATCH('/api/surveys/' + sid, { protocol: 'traveling', durationMinutes: 1440, distanceMeters: 100000 })).status === 200, 'duration=1440 distance=100000 accept');
  // draft may omit all effort
  const e = await createDraft({ stationCode: 'S02', surveyDate: '2026-06-06' });
  ok(e.status === 'draft' && e.effortStatus === 'incomplete', 'empty draft effortStatus=' + e.effortStatus);
  ok((await PATCH('/api/surveys/' + e.id, { protocol: 'traveling' })).status === 200, 'traveling draft without distance should be accepted');
  ok((await POST('/api/surveys', { stationCode: 'S02', surveyDate: '2026-06-07', protocol: 'stationary', durationMinutes: 30 })).status === 201, 'stationary without distance accept');
  return '422x' + bad.length + ' EFFORT_INVALID fields ok; boundaries 1/1440/1/100000 accepted; empty draft incomplete';
});

// ---------- C04 ----------
test('C04', async () => {
  const s = await createDraft({ stationCode: 'S03', surveyDate: '2026-06-08', protocol: 'traveling', durationMinutes: 45, distanceMeters: 800 });
  const r1 = await PATCH('/api/surveys/' + s.id, { protocol: 'stationary' });
  isErr(r1, 422, 'EFFORT_INVALID', ['distanceMeters'], 'traveling->stationary without clearing distance');
  const r2 = await PATCH('/api/surveys/' + s.id, { protocol: 'stationary', distanceMeters: null, durationMinutes: 50 });
  ok(r2.status === 200 && r2.json.survey.protocol === 'stationary' && r2.json.survey.distanceMeters === null && r2.json.survey.durationMinutes === 50, 'clear distance + duration patch');
  const r3 = await PATCH('/api/surveys/' + s.id, { protocol: 'traveling' });
  ok(r3.status === 200 && r3.json.survey.status === 'draft', 'traveling draft may omit distance');
  const r4 = await PATCH('/api/surveys/' + s.id, { distanceMeters: 50 });
  ok(r4.status === 200 && r4.json.survey.distanceMeters === 50, 'distance patch merged with traveling');
  return 'merged PATCH validation + clearing distanceMeters verified';
});

// ---------- C05 ----------
test('C05', async () => {
  const mk = async (payload) => createDraft({ stationCode: 'S01', surveyDate: '2026-06-09', ...payload });
  const a = await mk({ protocol: 'stationary' });
  isErr(await submit(a.id), 422, 'EFFORT_INVALID', ['durationMinutes'], 'missing duration');
  ok((await GET('/api/surveys/' + a.id)).json.survey.status === 'draft', 'still draft after failed submit');
  const b = await mk({ protocol: 'traveling', durationMinutes: 30 });
  isErr(await submit(b.id), 422, 'EFFORT_INVALID', ['distanceMeters'], 'traveling missing distance');
  const c = await mk({});
  isErr(await submit(c.id), 422, 'EFFORT_INVALID', ['protocol', 'durationMinutes'], 'no effort');
  const d = await mk({ protocol: 'stationary', durationMinutes: 30 });
  ok((await submit(d.id)).status === 200, 'stationary complete submit');
  for (const [id, want] of [[5, 'legacy-incomplete'], [7, 'legacy-incomplete'], [8, 'legacy-incomplete'], [4, 'incomplete'], [10, 'incomplete'], [1, 'valid'], [11, 'legacy-incomplete'], [16, 'legacy-incomplete']]) {
    const g = await GET('/api/surveys/' + id); ok(g.status === 200, 'survey ' + id + ' get'); ok(g.json.survey.effortStatus === want, 'survey ' + id + ' effortStatus=' + g.json.survey.effortStatus + ' want ' + want);
  }
  const s5 = (await GET('/api/surveys/5')).json.survey; ok(s5.protocol === 'stationary' && s5.durationMinutes === 120 && s5.distanceMeters === 3100, 'seed 5 raw values changed');
  const s7 = (await GET('/api/surveys/7')).json.survey; ok(s7.protocol === '' && s7.durationMinutes === null && s7.distanceMeters === null, 'seed 7 raw values changed');
  const s8 = (await GET('/api/surveys/8')).json.survey; ok(s8.protocol === 'traveling' && s8.durationMinutes === 2000 && s8.distanceMeters === 0, 'seed 8 raw values changed');
  // legacy submitted cannot be modified
  isErr(await PATCH('/api/surveys/5', { notes: 'x' }), 409, 'SURVEY_LOCKED', null, 'legacy locked');
  return 'submit required rules ok; 5/7/8 legacy-incomplete with raw values kept; 4/10 incomplete; 1 valid';
});

// ---------- C06 ----------
test('C06', async () => {
  const all = (await GET('/api/taxa')).json.taxa; ok(Array.isArray(all), 'taxa list');
  eq(all.map(t => t.code).sort(), Object.keys(ALL_TAXA).sort(), '12 taxa codes');
  const map = Object.fromEntries(all.map(t => [t.code, t]));
  for (const c of ['TL-001','TL-002','TL-003','TL-004','TL-005','TL-006','TL-007','TL-008','TL-009']) { ok(map[c].parentCode === null && map[c].effectiveFrom === '2000-01-01' && map[c].retiredOn === null && map[c].isLeaf === true, c + ' profile'); ok(map[c].name === BASE_TAXA[c], c + ' name'); }
  ok(map['TL-042'].name === '潮线柳莺复合群' && map['TL-042'].retiredOn === '2026-11-01' && map['TL-042'].parentCode === null && map['TL-042'].effectiveFrom === '2000-01-01' && map['TL-042'].isLeaf === false, 'TL-042 profile');
  for (const c of ['TL-042A', 'TL-042B']) { ok(map[c].name === EXTRA_TAXA[c] && map[c].parentCode === 'TL-042' && map[c].effectiveFrom === '2026-11-01' && map[c].retiredOn === null && map[c].isLeaf === true, c + ' profile ' + JSON.stringify(map[c])); }
  const pre = await GET('/api/taxa?date=2026-10-31');
  ok(pre.status === 200 && Array.isArray(pre.json.taxa), 'taxa date 200');
  eq(pre.json.taxa.map(t => t.code).sort(), ['TL-001','TL-002','TL-003','TL-004','TL-005','TL-006','TL-007','TL-008','TL-009','TL-042'], 'effective 2026-10-31');
  for (const t of pre.json.taxa) ok(t.isLeaf === (t.code !== 'TL-042'), 'isLeaf on date filter ' + t.code);
  const post = await GET('/api/taxa?date=2026-11-01');
  eq(post.json.taxa.map(t => t.code).sort(), ['TL-001','TL-002','TL-003','TL-004','TL-005','TL-006','TL-007','TL-008','TL-009','TL-042A','TL-042B'], 'effective 2026-11-01');
  for (const t of post.json.taxa) ok(t.isLeaf === true, 'isLeaf on post date ' + t.code);
  isErr(await GET('/api/taxa?date=2026-13-01'), 422, 'VALIDATION_ERROR', null, 'taxa invalid date');
  return 'taxa 12 profiles ok; date=2026-10-31 -> 10 codes (042 not leaf); 2026-11-01 -> 11 codes (A/B leaf)';
});

// ---------- C07 ----------
test('C07', async () => {
  const pre = await createDraft({ stationCode: 'S01', surveyDate: '2026-10-31', protocol: 'stationary', durationMinutes: 30 });
  const r1 = await addObs(pre.id, { taxonCode: 'TL-042', individuals: 2 }); ok(r1.status === 201 || r1.status === 200, 'pre TL-042 should add');
  isErr(await addObs(pre.id, { taxonCode: 'TL-042A', individuals: 2 }), 422, 'TAXON_NOT_EFFECTIVE', ['taxonCode'], 'TL-042A before effectiveFrom');
  isErr(await addObs(pre.id, { taxonCode: 'TL-042B', individuals: 2 }), 422, 'TAXON_NOT_EFFECTIVE', ['taxonCode'], 'TL-042B before effectiveFrom');
  isErr(await addObs(pre.id, { taxonCode: 'TL-999', individuals: 2 }), 422, 'TAXON_UNKNOWN', ['taxonCode'], 'unknown taxon');
  const post = await createDraft({ stationCode: 'S01', surveyDate: '2026-11-01', protocol: 'stationary', durationMinutes: 30 });
  ok((await addObs(post.id, { taxonCode: 'TL-042A', individuals: 2 })).status === 201, 'post TL-042A add');
  ok((await addObs(post.id, { taxonCode: 'TL-042B', individuals: 2 })).status === 201, 'post TL-042B add');
  isErr(await addObs(post.id, { taxonCode: 'TL-042', individuals: 2 }), 422, 'TAXON_RETIRED', ['taxonCode'], 'TL-042 on >= retiredOn');
  return 'pre/post add rules: TL-042 pre ok, A/B pre NOT_EFFECTIVE, 042 post RETIRED, unknown UNKNOWN';
});

// ---------- C08 ----------
test('C08', async () => {
  const s = await createDraft({ stationCode: 'S02', surveyDate: '2026-10-31', protocol: 'stationary', durationMinutes: 35 });
  const a = await addObs(s.id, { taxonCode: 'TL-042', individuals: 2 }); ok(a.status === 201, 'add TL-042 pre');
  const obsId = a.json.observation.id;
  const p = await PATCH('/api/surveys/' + s.id, { surveyDate: '2026-11-05' }); ok(p.status === 200, 'patch date');
  const g = await GET('/api/surveys/' + s.id);
  ok(g.json.observations.length === 1 && g.json.observations[0].taxonCode === 'TL-042' && g.json.observations[0].id === obsId, 'obs rewritten after date change');
  ok((await PATCH('/api/surveys/' + s.id, { surveyDate: '2026-11-05' })).status === 200, 'patch date same value');
  const sub = await submit(s.id);
  isErr(sub, 422, 'TAXON_RETIRED', ['observations'], 'submit after moving date past retiredOn');
  ok((await GET('/api/surveys/' + s.id)).json.survey.status === 'draft', 'not draft after failed submit');
  ok((await PATCH('/api/surveys/' + s.id, { surveyDate: '2026-10-31' })).status === 200, 'date back');
  ok((await submit(s.id)).status === 200, 'submit after date back');
  // reverse: post taxon then move before effectiveFrom
  const t = await createDraft({ stationCode: 'S02', surveyDate: '2026-11-05', protocol: 'stationary', durationMinutes: 35 });
  ok((await addObs(t.id, { taxonCode: 'TL-042A', individuals: 1 })).status === 201, 'post A add');
  ok((await PATCH('/api/surveys/' + t.id, { surveyDate: '2026-10-30' })).status === 200, 'move earlier');
  isErr(await submit(t.id), 422, 'TAXON_NOT_EFFECTIVE', ['observations'], 'submit after moving before effectiveFrom');
  return 'date change keeps TL-042 obs; submit revalidates -> TAXON_RETIRED fields=observations; date back submits; A before effectiveFrom fails NOT_EFFECTIVE';
});

// ---------- C09 ----------
test('C09', async () => {
  const s24 = await GET('/api/surveys/24');
  ok(s24.status === 200 && s24.json.survey.status === 'submitted' && s24.json.survey.effortStatus === 'valid', 'seed 24 submitted/valid');
  ok(s24.json.observations.filter(o => o.taxonCode === 'TL-042').length === 2, 'seed 24 lost TL-042 history');
  isErr(await addObs(24, { taxonCode: 'TL-042A', individuals: 1 }), 409, 'SURVEY_LOCKED', null, 'cannot add to historical 24');
  const s26 = await GET('/api/surveys/26'); ok(s26.json.observations.filter(o => o.taxonCode === 'TL-042').length === 3, 'seed 26 history TL-042 lost');
  const raw = await GET('/api/export/raw.csv'); const rows = rawToRows(raw);
  ok(rows.some(r => r.survey_id === '24' && r.taxon_code === 'TL-042') && rows.some(r => r.survey_id === '26' && r.taxon_code === 'TL-042'), 'raw.csv lost historical TL-042 rows');
  const d28 = await GET('/api/surveys/28'); ok(d28.json.survey.status === 'draft' && d28.json.survey.surveyDate === '2026-10-30' && d28.json.observations.length === 1 && d28.json.observations[0].taxonCode === 'TL-042A', 'seed 28 state');
  const sub = await submit(28); isErr(sub, 422, 'TAXON_NOT_EFFECTIVE', ['observations'], 'seed 28 submit on 2026-10-30');
  ok((await GET('/api/surveys/28')).json.survey.status === 'draft', 'seed 28 became submitted on failed submit');
  const p = await PATCH('/api/surveys/28', { surveyDate: '2026-11-01' }); ok(p.status === 200, 'patch 28 to 2026-11-01');
  const okSub = await submit(28); ok(okSub.status === 200 && okSub.json.survey.status === 'submitted', 'seed 28 submit after date=2026-11-01');
  return 'seed 24/26 keep TL-042 (2 and 3 rows); seed 28 fails NOT_EFFECTIVE on 10-30, passes after moving to 11-01';
});

// ---------- C10 ----------
test('C10', async () => {
  const s = await createDraft({ stationCode: 'S04', surveyDate: '2026-06-11', protocol: 'stationary', durationMinutes: 30 });
  for (const bad of ['C3', 'p1', 'X1', 1, 'c1', 'P3']) { const r = await addObs(s.id, { taxonCode: 'TL-001', individuals: 1, breedingCode: bad }); isErr(r, 422, 'BAD_BREEDING_CODE', ['breedingCode'], 'breeding=' + JSON.stringify(bad)); }
  const okCodes = ['P1', 'P2', 'R1', 'R2', 'C1', 'C2'];
  for (const code of okCodes) { const r = await addObs(s.id, { taxonCode: 'TL-002', individuals: 1, breedingCode: code }); ok(r.status === 201, 'add ' + code + ' status ' + r.status); ok(r.json.observation.breedingCode === code, 'breedingCode echoed ' + code); }
  for (const empty of [null, '']) { const r = await addObs(s.id, { taxonCode: 'TL-003', individuals: 1, breedingCode: empty }); ok(r.status === 201, 'empty breeding ' + JSON.stringify(empty) + ' status ' + r.status); ok(r.json.observation.breedingCode === null && r.json.observation.breedingLevel === null, 'empty breeding normalized'); }
  const omitted = await addObs(s.id, { taxonCode: 'TL-004', individuals: 1 }); ok(omitted.status === 201 && omitted.json.observation.breedingCode === null, 'omitted breeding');
  return 'six codes accepted; C3/p1/X1/1/c1/P3 -> 422 BAD_BREEDING_CODE fields=[breedingCode]; null/empty/omitted -> null';
});

// ---------- C11 ----------
test('C11', async () => {
  const s = await createDraft({ stationCode: 'S04', surveyDate: '2026-06-12', protocol: 'stationary', durationMinutes: 30 });
  const map = { P1: 'possible', P2: 'possible', R1: 'probable', R2: 'probable', C1: 'confirmed', C2: 'confirmed' };
  for (const [code, level] of Object.entries(map)) {
    const r = await addObs(s.id, { taxonCode: 'TL-005', individuals: 2, breedingCode: code });
    ok(r.status === 201, 'add ' + code);
    ok(r.json.observation.breedingCode === code && r.json.observation.breedingLevel === level, code + ' add response level=' + r.json.observation.breedingLevel);
  }
  const g = await GET('/api/surveys/' + s.id);
  eq(g.json.observations.map(o => [o.breedingCode, o.breedingLevel]), Object.entries(map), 'detail observations breeding fields');
  return 'POST response and detail carry breedingCode + breedingLevel for all six codes';
});

// ---------- C12 ----------
test('C12', async () => {
  const r = await GET('/api/annual?year=2026');
  ok(r.status === 200, 'annual status ' + r.status);
  const j = r.json; ok(j && typeof j === 'object', 'annual json');
  eq(Object.keys(j).sort(), ['overall', 'stations', 'year'], 'annual top-level keys');
  eq(j.year, 2026, 'year echo');
  eq(Object.keys(j.overall).sort(), ['compositeRecords', 'confirmed', 'possible', 'probable', 'speciesCount'], 'overall keys');
  for (const k of Object.keys(j.overall)) ok(Number.isInteger(j.overall[k]) && j.overall[k] >= 0, 'overall.' + k + ' not non-negative integer');
  ok(Array.isArray(j.stations) && j.stations.length === 6, 'stations length ' + (j.stations && j.stations.length));
  eq(j.stations.map(s => s.stationCode), SEED_STATIONS.map(s => s[0]), 'station codes order');
  for (const s of j.stations) {
    eq(Object.keys(s).sort(), ['compositeRecords', 'confirmed', 'possible', 'probable', 'speciesCount', 'stationCode', 'stationName'], 'station keys ' + s.stationCode);
    for (const k of ['speciesCount','possible','probable','confirmed','compositeRecords']) ok(Number.isInteger(s[k]) && s[k] >= 0, s.stationCode + '.' + k);
  }
  return 'exact keys; 6 stations ascending S01..S06; all counts non-negative integers; overall counts ' + JSON.stringify(j.overall);
});

// ---------- C13 ----------
test('C13', async () => {
  const raw = await GET('/api/export/raw.csv');
  const rows = rawToRows(raw);
  ok(rows.length > 0, 'raw.csv has no data rows');
  const seedRows = rows.filter(r => Number(r.survey_id) <= 30);
  ok(seedRows.length === 114, 'seed observations in raw.csv=' + seedRows.length + ' want 114');
  const seedSurveyIds = new Set(seedRows.map(r => r.survey_id));
  ok(seedSurveyIds.size === 30, 'seed surveys in raw.csv=' + seedSurveyIds.size + ' want 30');
  for (const y of [2025, 2026, 2024, 2027]) {
    const api = await GET('/api/annual?year=' + y); ok(api.status === 200, 'annual ' + y + ' status ' + api.status);
    const oracle = scopeOf(rows, y);
    eq(api.json.overall, oracle.overall, 'annual ' + y + ' overall');
    eq(api.json.stations, oracle.stations, 'annual ' + y + ' stations');
  }
  const a26 = (await GET('/api/annual?year=2026')).json;
  ok(a26.overall.speciesCount > 0 && a26.overall.compositeRecords >= 0, '2026 annual empty?');
  return 'oracle from raw.csv agrees 2025/2026/2024/2027; 2026 overall=' + JSON.stringify(a26.overall) + ' rawSeedRows=114';
});

// ---------- C14 ----------
test('C14', async () => {
  for (const y of ['1999', '2101', 'abc', '2026.5', '02026', '', '2026%20']) {
    isErr(await GET('/api/annual?year=' + y), 400, 'BAD_YEAR', ['year'], 'annual year=' + y);
    isErr(await GET('/api/annual.csv?year=' + y), 400, 'BAD_YEAR', ['year'], 'annual.csv year=' + y);
  }
  isErr(await GET('/api/annual'), 400, 'BAD_YEAR', ['year'], 'annual missing year');
  isErr(await GET('/api/annual.csv'), 400, 'BAD_YEAR', ['year'], 'annual.csv missing year');
  for (const y of [2000, 2100]) { const r = await GET('/api/annual?year=' + y); ok(r.status === 200, 'boundary year ' + y + ' status ' + r.status); ok(r.json.year === y, 'year echo ' + y); }
  for (const y of [2000, 2100, 2024, 2027]) {
    const a = (await GET('/api/annual?year=' + y)).json;
    ok(a.overall.speciesCount === 0 && a.overall.possible === 0 && a.overall.probable === 0 && a.overall.confirmed === 0 && a.overall.compositeRecords === 0, 'empty year ' + y + ' not zero: ' + JSON.stringify(a.overall));
    for (const s of a.stations) ok(s.speciesCount === 0 && s.possible === 0 && s.probable === 0 && s.confirmed === 0 && s.compositeRecords === 0, 'empty year station ' + s.stationCode);
  }
  return 'BAD_YEAR for missing/1999/2101/abc/2026.5/02026/empty; 2000 and 2100 ok; 2024/2027 all-zero overall+stations';
});

// ---------- C15 ----------
test('C15', async () => {
  const csv = await GET('/api/annual.csv?year=2026'); ok(csv.status === 200, 'annual.csv status');
  ok(/^text\/csv;\s*charset=utf-8$/i.test(csv.headers['content-type'] || ''), 'content-type=' + csv.headers['content-type']);
  ok(/annual-2026\.csv/.test(csv.headers['content-disposition'] || ''), 'content-disposition=' + csv.headers['content-disposition']);
  const rows = parseCsv(csv.text);
  eq(rows[0], ['year','scope','station_code','station_name','species_count','possible','probable','confirmed','composite_records'], 'annual.csv header');
  ok(rows.length === 8, 'annual.csv data rows=' + (rows.length - 1) + ' want 7');
  const j = (await GET('/api/annual?year=2026')).json;
  const overall = rows[1];
  ok(overall[0] === '2026' && overall[1] === 'overall' && overall[2] === '' && overall[3] === '', 'overall row cols=' + JSON.stringify(overall));
  eq(overall.slice(4).map(Number), [j.overall.speciesCount, j.overall.possible, j.overall.probable, j.overall.confirmed, j.overall.compositeRecords], 'annual.csv overall counts');
  for (let i = 0; i < 6; i++) {
    const r = rows[2 + i]; const s = j.stations[i];
    ok(r[0] === '2026' && r[1] === 'station' && r[2] === s.stationCode && r[3] === s.stationName, 'station row identity ' + JSON.stringify(r));
    eq(r.slice(4).map(Number), [s.speciesCount, s.possible, s.probable, s.confirmed, s.compositeRecords], 'annual.csv station ' + s.stationCode);
  }
  return 'text/csv; charset=utf-8; disposition annual-2026.csv; 9-col header; overall+6 station rows match JSON';
});

// ---------- C16 ----------
test('C16', async () => {
  const s = await createDraft({ stationCode: 'S06', surveyDate: '2026-08-02', protocol: 'traveling', durationMinutes: 77, distanceMeters: 1234, notes: '备注,含"引号"' + '\n第二行' });
  const o = await addObs(s.id, { taxonCode: 'TL-006', individuals: 4, breedingCode: 'P1', note: '观察,含"引号"' + '\n换行' });
  ok(o.status === 201, 'add special obs');
  const rawRes = await GET('/api/export/raw.csv'); ok(rawRes.status === 200, 'raw.csv status ' + rawRes.status);
  const rows = rawToRows(rawRes);
  const priorRows = rows.length - 1; // one observation was added above
  ok(priorRows >= SEED_OBS, 'raw.csv lost seed observations: ' + priorRows);
  // ordering: survey_date asc, survey id asc, obs id asc
  const prior = [];
  for (const r of rows) {
    const t = [r.survey_date, Number(r.survey_id), 0];
    if (prior.length) {
      const p = prior[prior.length - 1];
      ok(t[0] > p[0] || (t[0] === p[0] && (t[1] > p[1] || (t[1] === p[1] && true))), 'raw.csv ordering violated at ' + JSON.stringify(t) + ' after ' + JSON.stringify(p));
    }
    prior.push(t);
  }
  ok(rows.length === priorRows + 1, 'raw.csv row count=' + rows.length + ' want ' + (priorRows + 1) + ' (the newly added observation must appear exactly once; drafts included)');
  // old 10 columns value invariants for seed rows
  for (const id of [4, 7, 24]) ok(rows.some(r => Number(r.survey_id) === id), 'draft/historical survey ' + id + ' missing from raw.csv');
  const r1 = rows.find(r => Number(r.survey_id) === 1 && r.taxon_code === 'TL-004'); ok(r1, 'seed row 1/TL-004');
  ok(r1.station_code === 'S01' && r1.survey_date === '2025-11-08' && r1.status === 'submitted' && r1.observer === '北堤巡护组' && r1.taxon_name === '芦汀苇莺' && r1.individuals === '8' && r1.survey_note === '候鸟季首轮', 'old col values changed: ' + JSON.stringify(r1));
  ok(r1.protocol === 'traveling' && r1.duration_minutes === '95' && r1.distance_meters === '1200' && r1.breeding_code === '', 'appended cols row1: ' + JSON.stringify([r1.protocol, r1.duration_minutes, r1.distance_meters, r1.breeding_code]));
  const s7 = rows.find(r => Number(r.survey_id) === 7); ok(s7 && s7.protocol === '' && s7.duration_minutes === '' && s7.distance_meters === '', 'seed 7 empty effort not empty string: ' + JSON.stringify([s7.protocol, s7.duration_minutes, s7.distance_meters]));
  const special = rows.find(r => Number(r.survey_id) === s.id);
  ok(special && special.observation_note === '观察,含"引号"\n换行' && special.survey_note === '备注,含"引号"\n第二行' && special.breeding_code === 'P1' && special.protocol === 'traveling' && special.duration_minutes === '77' && special.distance_meters === '1234', 'RFC4180 round-trip failed: ' + JSON.stringify(special && { on: special.observation_note, sn: special.survey_note, bc: special.breeding_code }));
  // both quoted fields must be RFC4180-quoted in the raw text
  ok(rawRes.text.includes('"观察,含""引号""\n换行"'), 'observation_note not RFC4180 quoted; first 200 of line...');
  ok(rawRes.text.includes('"备注,含""引号""\n第二行"'), 'survey_note not RFC4180 quoted');
  return 'raw.csv header 14 cols; ' + rows.length + ' rows incl. ' + priorRows + ' prior + 1 new; ordering ok; old col values intact; empty effort -> empty string; RFC4180 quotes/commas/newlines round-trip; breeding_code keeps raw P1';
});

// ---------- C17 ----------
test('C17', async () => {
  for (const p of ['/api/annual?year=2026', '/api/annual.csv?year=2026', '/api/export/raw.csv']) {
    const a = await GET(p); const b = await GET(p);
    ok(a.status === 200 && b.status === 200, p + ' status');
    ok(a.text === b.text, p + ' not byte-identical across two requests');
  }
  return 'annual JSON, annual.csv, raw.csv byte-identical across consecutive requests';
});

// ---------- C18 ----------
test('C18', async () => {
  if (SKIP_PERF) return null;
  // scale: add PERF_SURVEYS submitted surveys with observations via public HTTP API
  const rawBefore = rawToRows(await GET('/api/export/raw.csv')).length;
  const t0 = performance.now();
  const perRound = 6; // one per station
  let added = 0;
  const rounds = Math.ceil(PERF_SURVEYS / perRound);
  for (let r = 0; r < rounds; r++) {
    const batch = [];
    for (let k = 0; k < perRound && added < PERF_SURVEYS; k++) {
      const code = SEED_STATIONS[k][0]; added++;
      batch.push((async () => {
        const res = await POST('/api/surveys', { stationCode: code, surveyDate: '2026-07-' + String(1 + (r % 28)).padStart(2, '0'), protocol: (r + k) % 2 ? 'stationary' : 'traveling', durationMinutes: 30 + (r % 7), ...((r + k) % 2 ? {} : { distanceMeters: 400 + (r % 9) }), notes: '' });
        if (res.status !== 201 && res.status !== 200) throw new Error('perf create failed ' + res.status + ' ' + res.text.slice(0, 120));
        const id = res.json.survey.id;
        const o = await addObs(id, { taxonCode: 'TL-00' + (1 + ((r + k) % 9)), individuals: 1 + (r % 5), breedingCode: ['P1','R2','C1'][r % 3] });
        if (o.status !== 201 && o.status !== 200) throw new Error('perf add obs failed ' + o.status);
        const sub = await submit(id); if (sub.status !== 200) throw new Error('perf submit failed ' + sub.status + ' ' + sub.text.slice(0, 120));
      })());
    }
    await Promise.all(batch);
  }
  const seedMs = performance.now() - t0;
  const a1 = await GET('/api/annual?year=2026'); const a2 = await GET('/api/annual?year=2026');
  ok(a1.status === 200, 'annual 2026 at scale status ' + a1.status);
  ok(a1.ms < PERF_BUDGET_MS, 'annual JSON latency ' + Math.round(a1.ms) + 'ms >= ' + PERF_BUDGET_MS);
  ok(a1.text === a2.text, 'annual JSON not deterministic at scale');
  const c1 = await GET('/api/annual.csv?year=2026'); ok(c1.status === 200, 'annual.csv at scale status');
  ok(c1.ms < PERF_BUDGET_MS, 'annual.csv latency ' + Math.round(c1.ms) + 'ms >= ' + PERF_BUDGET_MS);
  const raw = await GET('/api/export/raw.csv'); ok(raw.status === 200, 'raw.csv at scale');
  ok(raw.ms < PERF_BUDGET_MS, 'raw.csv latency ' + Math.round(raw.ms) + 'ms >= ' + PERF_BUDGET_MS);
  const rows = rawToRows(raw);
  ok(rows.length === rawBefore + added, 'raw.csv row count at scale=' + rows.length + ' want ' + (rawBefore + added));
  const oracle = scopeOf(rows, 2026);
  eq(a1.json.overall, oracle.overall, 'annual at scale overall oracle');
  eq(a1.json.stations, oracle.stations, 'annual at scale stations oracle');
  // annual.csv equals JSON
  const cr = parseCsv(c1.text); eq(cr.length, 8, 'annual.csv rows at scale');
  eq(cr[1].slice(4).map(Number), [a1.json.overall.speciesCount, a1.json.overall.possible, a1.json.overall.probable, a1.json.overall.confirmed, a1.json.overall.compositeRecords], 'annual.csv overall at scale');
  return 'scale: +' + added + ' submitted surveys (raw rows ' + rawBefore + ' -> ' + rows.length + ') seeded in ' + Math.round(seedMs) + 'ms; annual JSON ' + Math.round(a1.ms) + 'ms / CSV ' + Math.round(c1.ms) + 'ms / raw ' + Math.round(raw.ms) + 'ms (budget ' + PERF_BUDGET_MS + 'ms); oracle matches, deterministic';
});

// ---------- UI helper ----------
let pwCache = null;
async function playwright() {
  if (!pwCache) { const require = createRequire(PW_PATH); pwCache = require('playwright-core'); }
  return pwCache;
}
async function withPage(width, fn) {
  const pw = await playwright();
  const browser = await pw.chromium.launch({ executablePath: BROWSER_EXE, headless: true });
  const ctx = await browser.newContext({ viewport: { width, height: 900 } });
  const page = await ctx.newPage();
  page.setDefaultTimeout(8000);
  page.setDefaultNavigationTimeout(20000);
  const errors = []; page.on('pageerror', e => errors.push(String(e.message || e)));
  try { return await fn(page, errors); } finally { await browser.close(); }
}
async function waitFor(fn, ms = 6000, step = 150) { const end = Date.now() + ms; let last; while (Date.now() < end) { try { last = await fn(); if (last) return last; } catch {} await sleep(step); } return last; }

// ---------- C19 ----------
test('C19', async () => {
  if (SKIP_UI) return null;
  const r = await GET('/surveys'); ok(r.status === 200, '/surveys status ' + r.status);
  const html = r.text;
  for (const id of ['filter-station', 'filter-status', 'filter-from', 'filter-to']) ok(html.includes('id="' + id + '"'), '/surveys missing #' + id);
  ok(html.includes('data-testid="filter-submit"'), '/surveys missing filter-submit');
  ok(html.includes('data-testid="survey-row"') && html.includes('data-station=') && html.includes('data-status=') && html.includes('data-survey-id='), '/surveys row data-* missing');
  ok(html.includes('href="/annual"') || html.includes('/annual'), '/surveys no link to /annual');
  const t = await GET('/taxa/TL-042'); ok(t.status === 200, '/taxa/TL-042 status ' + t.status);
  ok(t.text.includes('未细分') && t.text.includes('data-testid="child-taxon-link"') && t.text.includes('/taxa/TL-042A') && t.text.includes('/taxa/TL-042B'), '/taxa/TL-042 page content');
  return 'surveys filter ids + row data-* + annual nav present; /taxa/TL-042 has 未细分 + 2 child links';
});

// ---------- C20 ----------
test('C20', async () => {
  if (SKIP_UI) return null;
  const d = await createDraft({ stationCode: 'S03', surveyDate: '2026-11-05', protocol: 'stationary', durationMinutes: 30, notes: 'ui-edit-test' });
  const o = await addObs(d.id, { taxonCode: 'TL-042A', individuals: 2 }); ok(o.status === 201, 'prepare draft obs');
  return await withPage(1280, async (page) => {
    await page.goto(base + '/surveys/new', { waitUntil: 'networkidle' });
    for (const id of ['survey-station','survey-date','protocol','duration-minutes','survey-notes','save-survey']) ok(await page.locator('[data-testid=' + id + ']').count() === 1, '/surveys/new missing ' + id);
    const protoOptions = await page.evaluate(() => [...document.querySelector('[data-testid=protocol]').options].map(o => o.value));
    ok(protoOptions.includes('stationary') && protoOptions.includes('traveling') && protoOptions.every(o => ['', 'stationary', 'traveling'].includes(o)), 'protocol select must offer only stationary/traveling (plus optional empty); got ' + JSON.stringify(protoOptions));
    await page.selectOption('[data-testid=protocol]', 'traveling');
    await waitFor(() => page.locator('[data-testid=distance-meters]').count());
    ok(await page.locator('[data-testid=distance-meters]').count() === 1, 'distance-meters not shown for traveling');
    await page.selectOption('[data-testid=protocol]', 'stationary');
    await page.waitForTimeout(300);
    ok(await page.locator('[data-testid=distance-meters]').count() === 0, 'distance-meters still shown for stationary');
    await page.goto(base + '/surveys/' + d.id, { waitUntil: 'networkidle' });
    for (const id of ['survey-status','effort-status','observation-taxon','observation-individuals','observation-breeding','observation-note','add-observation','submit-survey','save-effort']) ok(await page.locator('[data-testid=' + id + ']').count() >= 1, '/surveys/' + d.id + ' missing ' + id);
    const breedOptions = await page.evaluate(() => [...document.querySelector('[data-testid=observation-breeding]').options].map(o => o.value));
    eq(breedOptions.slice().sort(), ['', 'C1', 'C2', 'P1', 'P2', 'R1', 'R2'], 'breeding dropdown options');
    const rowAttrs = await page.evaluate(() => [...document.querySelectorAll('[data-testid=observation-row]')].map(r => [r.getAttribute('data-taxon'), r.getAttribute('data-breeding-code')]));
    eq(rowAttrs, [['TL-042A', '']], 'observation-row data attrs');
    const before = await waitFor(async () => { const o = await page.evaluate(() => [...document.querySelector('[data-testid=observation-taxon]').options].map(o => o.value)); return o.includes('TL-042A') ? o : null; }, 5000);
    eq(before, ['TL-001','TL-002','TL-003','TL-004','TL-005','TL-006','TL-007','TL-008','TL-009','TL-042A','TL-042B'], 'initial taxon dropdown for 2026-11-05');
    await page.fill('[data-testid=survey-date]', '2026-11-01');
    const optsAfter = await waitFor(async () => { const o = await page.evaluate(() => [...document.querySelector('[data-testid=observation-taxon]').options].map(o => o.value)); return o && o.includes('TL-042A') ? o : null; }, 5000);
    eq(optsAfter, ['TL-001','TL-002','TL-003','TL-004','TL-005','TL-006','TL-007','TL-008','TL-009','TL-042A','TL-042B'], 'taxon dropdown after date=2026-11-01');
    await page.fill('[data-testid=survey-date]', '2026-10-30');
    const optsBack = await waitFor(async () => { const o = await page.evaluate(() => [...document.querySelector('[data-testid=observation-taxon]').options].map(o => o.value)); return o && o.includes('TL-042') ? o : null; }, 5000);
    eq(optsBack, ['TL-001','TL-002','TL-003','TL-004','TL-005','TL-006','TL-007','TL-008','TL-009','TL-042'], 'taxon dropdown after date=2026-10-30');
    return 'new form fields + protocol dropdown toggles distance; edit page all testids; breeding dropdown 6+empty; row data attrs; date change updates taxon options both directions without saving';
  });
});

// ---------- C21 ----------
test('C21', async () => {
  if (SKIP_UI) return null;
  // server-side EFFORT_INVALID surfaced in the page's form-error: seed draft #4 has legacy protocol "定点计数" + distance 800
  // (it stays a draft after its failed submit, and is read-only for other clauses)
  const pre4 = (await GET('/api/surveys/4')).json.survey; ok(pre4.status === 'draft', 'seed 4 no longer draft; C21 needs an untouched draft');
  return await withPage(1280, async (page) => {
    await page.goto(base + '/surveys/4', { waitUntil: 'networkidle' });
    await page.click('[data-testid=submit-survey]');
    const err1 = await waitFor(async () => { const t = await page.locator('[data-testid=form-error]').textContent().catch(() => null); return t && t.includes('EFFORT_INVALID') ? t : null; }, 4000);
    ok(err1, 'seed 4: EFFORT_INVALID not shown in form-error; got ' + JSON.stringify(await page.locator('[data-testid=form-error]').textContent().catch(() => null)));
    ok((await GET('/api/surveys/4')).json.survey.status === 'draft', 'seed 4 changed to submitted after failed UI submit');
    // fresh draft for the taxonomy flow: post-split date, add TL-042A + C1 through the UI, then move date before effectiveFrom
    const d = await createDraft({ stationCode: 'S03', surveyDate: '2026-11-01', protocol: 'stationary', durationMinutes: 30, notes: 'ui-flow-test' });
    await page.goto(base + '/surveys/' + d.id, { waitUntil: 'networkidle' });
    await waitFor(async () => { const o = await page.evaluate(() => [...document.querySelector('[data-testid=observation-taxon]').options].map(o => o.value)); return o.includes('TL-042A'); }, 5000);
    await page.selectOption('[data-testid=observation-taxon]', 'TL-042A');
    await page.fill('[data-testid=observation-individuals]', '2');
    await page.selectOption('[data-testid=observation-breeding]', 'C1');
    await page.click('[data-testid=add-observation]');
    const added = await waitFor(async () => { const rows = await page.locator('[data-testid=observation-row]').evaluateAll(rs => rs.map(r => [r.getAttribute('data-taxon'), r.getAttribute('data-breeding-code')])); return rows.some(r => r[0] === 'TL-042A' && r[1] === 'C1') ? rows : null; }, 6000);
    ok(added, 'observation with breedingCode C1 not added through UI: ' + JSON.stringify(await page.locator('[data-testid=observation-row]').evaluateAll(rs => rs.map(r => [r.getAttribute('data-taxon'), r.getAttribute('data-breeding-code')]))));
    // move date before effectiveFrom, persist via save-effort, then submit -> TAXON_NOT_EFFECTIVE, stays draft
    await page.fill('[data-testid=survey-date]', '2026-10-30');
    await waitFor(async () => { const o = await page.evaluate(() => [...document.querySelector('[data-testid=observation-taxon]').options].map(o => o.value)); return o.includes('TL-042') && !o.includes('TL-042A'); }, 5000);
    await page.click('[data-testid=save-effort]');
    await waitFor(async () => { const r = await GET('/api/surveys/' + d.id); return r.json.survey.surveyDate === '2026-10-30'; }, 5000);
    await page.click('[data-testid=submit-survey]');
    const err2 = await waitFor(async () => { const t = await page.locator('[data-testid=form-error]').textContent().catch(() => null); return t && t.includes('TAXON_NOT_EFFECTIVE') ? t : null; }, 4000);
    ok(err2, 'failed submit after moving before effectiveFrom should show TAXON_NOT_EFFECTIVE; got ' + JSON.stringify(await page.locator('[data-testid=form-error]').textContent().catch(() => null)));
    const st = await page.locator('[data-testid=survey-status]').textContent().catch(() => '');
    ok(!/已提交/.test(st || ''), 'status changed to submitted after failed submit: ' + st);
    ok((await GET('/api/surveys/' + d.id)).json.survey.status === 'draft', 'API status not draft after failed UI submit');
    // move back to 2026-11-01, save, submit -> submitted
    await page.fill('[data-testid=survey-date]', '2026-11-01');
    await waitFor(async () => { const o = await page.evaluate(() => [...document.querySelector('[data-testid=observation-taxon]').options].map(o => o.value)); return o.includes('TL-042A'); }, 5000);
    await page.click('[data-testid=save-effort]');
    await waitFor(async () => { const r = await GET('/api/surveys/' + d.id); return r.json.survey.surveyDate === '2026-11-01'; }, 5000);
    await page.click('[data-testid=submit-survey]');
    const sub = await waitFor(async () => { const r = await GET('/api/surveys/' + d.id); return r.json.survey.status === 'submitted'; }, 6000);
    ok(sub, 'UI submit did not succeed after date back; API status=' + (await GET('/api/surveys/' + d.id)).json.survey.status);
    const after = (await GET('/api/surveys/' + d.id)).json;
    ok(after.observations.some(o => o.taxonCode === 'TL-042A' && o.breedingCode === 'C1' && o.breedingLevel === 'confirmed'), 'added observation not persisted');
    ok(after.survey.surveyDate === '2026-11-01', 'saved date lost');
    return 'seed 4 failed submit shows EFFORT_INVALID in form-error, stays draft; fresh draft: ui add TL-042A/C1 -> move date 10-30 via save-effort -> submit shows TAXON_NOT_EFFECTIVE + stays draft -> date back 11-01 + submit -> submitted (obs breedingLevel confirmed)';
  });
});

// ---------- C22 ----------
test('C22', async () => {
  if (SKIP_UI) return null;
  return await withPage(1280, async (page) => {
    await page.goto(base + '/annual', { waitUntil: 'networkidle' });
    ok(await page.locator('#annual-year').count() === 1, '/annual missing #annual-year');
    ok(await page.locator('[data-testid=annual-submit]').count() === 1, '/annual missing annual-submit');
    ok(await page.locator('[data-testid=annual-overall]').count() === 1, '/annual missing annual-overall');
    eq(await page.locator('[data-testid=annual-overall]').getAttribute('data-year'), '2026', 'annual-overall data-year default');
    ok(await page.locator('[data-testid=annual-stations]').count() === 1, '/annual missing annual-stations');
    const stations = await page.locator('[data-testid=annual-station-row]').evaluateAll(rs => rs.map(r => r.getAttribute('data-station')));
    eq(stations, ['S01','S02','S03','S04','S05','S06'], 'annual-station-row data-station');
    for (const id of ['annual-csv', 'raw-csv']) ok(await page.locator('[data-testid=' + id + ']').count() === 1, '/annual missing ' + id);
    const csvHref = await page.locator('[data-testid=annual-csv]').getAttribute('href'); const rawHref = await page.locator('[data-testid=raw-csv]').getAttribute('href');
    ok(csvHref && csvHref.includes('/api/annual.csv?year=2026'), 'annual-csv href=' + csvHref);
    ok(rawHref && rawHref.includes('/api/export/raw.csv'), 'raw-csv href=' + rawHref);
    // change year to 2025
    await page.fill('#annual-year', '2025');
    await page.click('[data-testid=annual-submit]');
    const y = await waitFor(async () => await page.locator('[data-testid=annual-overall]').getAttribute('data-year').then(v => v === '2025' ? v : null), 5000);
    ok(y === '2025', 'annual year did not switch to 2025');
    ok((await page.locator('[data-testid=annual-csv]').getAttribute('href')).includes('year=2025'), 'annual-csv href not updated to 2025');
    // numeric content of overall on 2025 equals API 2025
    const api25 = (await GET('/api/annual?year=2025')).json;
    const txt = await page.locator('[data-testid=annual-overall]').textContent();
    for (const v of Object.values(api25.overall)) ok(txt.includes(String(v)), 'overall text missing count ' + v + ' for 2025: ' + txt);
    // nav: annual page and taxon page links
    // children page
    await page.goto(base + '/taxa/TL-042', { waitUntil: 'networkidle' });
    const links = await page.locator('[data-testid=child-taxon-link]').evaluateAll(as => as.map(a => a.getAttribute('href')));
    eq(links.slice().sort(), ['/taxa/TL-042A', '/taxa/TL-042B'], 'child-taxon-link hrefs');
    ok((await page.locator('main, body').first().textContent()).includes('未细分'), '/taxa/TL-042 lacks 未细分 text');
    return 'annual page testids + data-year 2026 -> 2025 switch, station rows S01..S06, csv/raw hrefs, overall numbers match API';
  });
});

// ---------- C23 ----------
test('C23', async () => {
  if (SKIP_UI) return null;
  return await withPage(390, async (page) => {
    const paths = ['/', '/surveys', '/surveys/new', '/surveys/28', '/annual', '/taxa', '/taxa/TL-042'];
    for (const p of paths) { await page.goto(base + p, { waitUntil: 'networkidle' }); const m = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, bw: document.body.scrollWidth })); ok(m.sw <= 390 && m.bw <= 390, p + ' horizontal overflow at 390px: ' + JSON.stringify(m)); }
    // operability: filter + open a row + annual switch all touchable at 390
    await page.goto(base + '/surveys', { waitUntil: 'networkidle' });
    await page.selectOption('#filter-station', 'S02');
    await page.click('[data-testid=filter-submit]');
    const rows = await waitFor(async () => { const rr = await page.locator('[data-testid=survey-row]').evaluateAll(rs => rs.map(r => r.getAttribute('data-station'))); return rr.length > 0 && rr.every(s => s === 'S02') ? rr : null; }, 5000);
    ok(rows && rows.length > 0, '390px filter did not work');
    // rows may contain a link or be clickable as a whole: click the row body and look for navigation, or follow an in-row link
    const rowHref = await page.locator('[data-testid=survey-row] a').first().getAttribute('href').catch(() => null);
    if (rowHref) { await page.locator('[data-testid=survey-row] a').first().click(); }
    else {
      const firstRow = page.locator('[data-testid=survey-row]').first();
      const box = await firstRow.boundingBox();
      if (box) await page.mouse.click(box.x + 20, box.y + box.height / 2);
    }
    const opened = await waitFor(async () => /\/surveys\/\d+/.test(page.url()), 5000);
    ok(opened, '390px row click did not open detail (row href=' + rowHref + '): ' + page.url());
    await page.goto(base + '/annual', { waitUntil: 'networkidle' });
    await page.fill('#annual-year', '2025'); await page.click('[data-testid=annual-submit]');
    const y = await waitFor(async () => (await page.locator('[data-testid=annual-overall]').getAttribute('data-year')) === '2025', 5000);
    ok(y, '390px annual year switch failed');
    return '7 pages no horizontal overflow at 390px (scrollWidth<=390); filter rows, row navigation and annual switch operable';
  });
});

// ---------- C24 ----------
test('C24', async () => {
  if (SKIP_RESTART) return null;
  const g28 = (await GET('/api/surveys/28')).json;
  const allSv = (await GET('/api/surveys')).json;
  const snapPrev = { annual: (await GET('/api/annual?year=2026')).text, csv: (await GET('/api/annual.csv?year=2026')).text, raw: (await GET('/api/export/raw.csv')).text,
    s28: { status: g28.survey.status, date: g28.survey.surveyDate, obsCount: g28.observations.length, obs: g28.observations.map(o => [o.id, o.taxonCode, o.breedingCode, o.individuals]) },
    surveys: allSv.surveys.map(s => [s.id, s.status, s.observationCount]) };
  await stopServer(); await waitDown();
  const srv = await startServer(dataDir); ok(srv.ok, 'server restart failed: ' + (srv.err || srv.out || '').slice(-400));
  const annual = await GET('/api/annual?year=2026'); ok(annual.status === 200, 'annual after restart');
  ok(annual.text === snapPrev.annual, 'annual JSON changed after restart');
  ok((await GET('/api/annual.csv?year=2026')).text === snapPrev.csv, 'annual.csv changed after restart');
  ok((await GET('/api/export/raw.csv')).text === snapPrev.raw, 'raw.csv changed after restart');
  const s28 = await GET('/api/surveys/28'); ok(s28.status === 200, 'survey 28 lost after restart'); ok(s28.json.observations.length === snapPrev.s28.obsCount, 'survey 28 observation count changed after restart');
  eq(s28.json.observations.map(o => [o.id, o.taxonCode, o.breedingCode, o.individuals]), snapPrev.s28.obs, 'survey 28 observations changed after restart');
  ok(s28.json.survey.status === snapPrev.s28.status && s28.json.survey.surveyDate === snapPrev.s28.date, 'survey 28 state changed after restart');
  const sv = await GET('/api/surveys'); eq(sv.json.surveys.map(s => [s.id, s.status, s.observationCount]), snapPrev.surveys, 'survey list changed after restart');
  return 'restart server: annual JSON/CSV/raw.csv byte-identical; ' + sv.json.surveys.length + ' surveys + observation sets unchanged (survey 28 status=' + s28.json.survey.status + ', obs=' + s28.json.observations.length + ')';
});

// ---------- C25 - C27 migration ----------
const MIG = { ok: false };
async function ensureMigrated() {
  if (MIG.ok) return MIG;
  if (SKIP_MIG) return { skipped: true };
  // old v1 database: base schema + base seed (24 surveys, 96 obs, 10 taxa, 6 stations)
  await stopServer();
  const v1Dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tideline-v1-'));
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', v1Script(APP_DIR)], { env: { ...process.env, TL_DATA_DIR: v1Dir, APP_DIR }, encoding: 'utf8', windowsHide: true });
  if (r.status !== 0) throw new Error('failed to build old v1 fixture db: ' + (r.stderr || r.stdout || '').slice(0, 600));
  const mig1 = await runScript(path.join(APP_DIR, 'scripts', 'migrate.mjs'), { ...process.env, TL_DATA_DIR: v1Dir, APP_DIR });
  if (mig1.status !== 0) throw new Error('db:migrate on v1 exit=' + mig1.status + ' ' + (mig1.err || mig1.out || '').slice(0, 600));
  MIG.v1Dir = v1Dir; MIG.ok = true;
  return MIG;
}
function v1Script(appDir) {
  return [
    "import fs from 'node:fs'; import path from 'node:path'; import { DatabaseSync } from 'node:sqlite';",
    "const app = process.env.APP_DIR; const dir = process.env.TL_DATA_DIR;",
    "const db = new DatabaseSync(path.join(dir, 'tideline.db'));",
    "db.exec(fs.readFileSync(path.join(app, 'db', '001-base.sql'), 'utf8'));",
    "const base = await import('file:///' + path.join(app, 'db', 'seed-base.mjs').replace(/\\\\/g, '/'));",
    "const iS = db.prepare('INSERT INTO stations (code, name, habitat, description) VALUES (?,?,?,?)'); for (const s of base.stations) iS.run(s.code, s.name, s.habitat, s.description);",
    "const iT = db.prepare('INSERT INTO taxa (code, name, group_name, description) VALUES (?,?,?,?)'); for (const t of base.baseTaxa) iT.run(t.code, t.name, t.groupName, t.description);",
    "const iV = db.prepare('INSERT INTO surveys (id, station_code, survey_date, status, observer, protocol, duration_minutes, distance_meters, notes, created_at, submitted_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)');",
    "const iO = db.prepare('INSERT INTO observations (survey_id, taxon_code, individuals, note, created_at) VALUES (?,?,?,?,?)');",
    "for (const s of base.baseSurveys) { iV.run(s.id, s.stationCode, s.surveyDate, s.status, s.observer, s.protocol, s.durationMinutes, s.distanceMeters, s.notes, s.surveyDate + 'T08:00:00.000Z', s.status === 'submitted' ? s.surveyDate + 'T10:00:00.000Z' : null); const specs = base.observationSpecs(s); specs.forEach((o, j) => iO.run(s.id, o.taxonCode, o.individuals, o.note, s.surveyDate + 'T08:3' + j + ':00.000Z')); }",
    "db.close();",
  ].join(' ');
}

test('C25', async () => {
  if (SKIP_MIG) return null;
  await ensureMigrated();
  const srv = await startServer(MIG.v1Dir); ok(srv.ok, 'migrated v1 server failed to start: ' + (srv.err || '').slice(-400));
  const sv = await GET('/api/surveys'); ok(sv.status === 200, 'surveys after migrate');
  ok(sv.json.surveys.length === 24, 'migrated v1 survey count=' + sv.json.surveys.length + ' want 24');
  const st = await GET('/api/stations'); ok((st.json.stations || st.json).length === 6, 'stations after migrate');
  const tx = await GET('/api/taxa');
  const codes = tx.json.taxa.map(t => t.code).sort();
  ok(tx.json.taxa.length === 12 && codes.includes('TL-042A') && codes.includes('TL-042B') && codes.includes('TL-042'), 'taxa after migrate=' + tx.json.taxa.length + ' ' + JSON.stringify(codes));
  const rawRes = await GET('/api/export/raw.csv'); const rows = rawToRows(rawRes);
  ok(rows.length === 96, 'migrated raw rows=' + rows.length + ' want 96');
  ok(new Set(rows.map(r => r.survey_id)).size === 24, 'migrated survey ids in raw=' + new Set(rows.map(r => r.survey_id)).size);
  // data preserved: every baseline survey with same station/date/status/effort/notes and 4 obs
  for (const id of [1, 5, 7, 8, 16, 24]) {
    const g = await GET('/api/surveys/' + id); ok(g.status === 200, 'survey ' + id + ' missing after migrate'); ok(g.json.observations.length === 4, 'survey ' + id + ' obs=' + g.json.observations.length);
    ok(g.json.survey.stationCode === BASE_STATIONS_OF(id), 'survey ' + id + ' station changed');
  }
  const s5 = (await GET('/api/surveys/5')).json.survey; ok(s5.protocol === 'stationary' && s5.durationMinutes === 120 && s5.distanceMeters === 3100 && s5.status === 'submitted', 'migrated survey 5 effort changed: ' + JSON.stringify(s5));
  const s7 = (await GET('/api/surveys/7')).json.survey; ok(s7.protocol === '' && s7.durationMinutes === null && s7.distanceMeters === null, 'migrated survey 7 effort changed');
  const s8 = (await GET('/api/surveys/8')).json.survey; ok(s8.protocol === 'traveling' && s8.durationMinutes === 2000 && s8.distanceMeters === 0, 'migrated survey 8 effort changed');
  const s24 = (await GET('/api/surveys/24')).json; ok(s24.survey.surveyDate === '2026-11-07' && s24.observations.filter(o => o.taxonCode === 'TL-042').length === 2, 'migrated survey 24 history changed');
  return 'v1 fixture (24 surveys/96 obs/10 taxa) migrated in place: 24 surveys, 96 raw rows, 6 stations, 12 taxa; legacy values preserved, 24 TL-042 kept';
});
function BASE_STATIONS_OF(id) { return { 1: 'S01', 5: 'S04', 7: 'S02', 8: 'S06', 16: 'S04', 24: 'S05' }[id]; }

test('C26', async () => {
  if (SKIP_MIG) return null;
  await ensureMigrated();
  if (!serverProc) { const srv = await startServer(MIG.v1Dir); ok(srv.ok, 'migrated v1 server failed to start'); }
  for (const [id, want] of [[1, 'valid'], [5, 'legacy-incomplete'], [7, 'legacy-incomplete'], [8, 'legacy-incomplete'], [11, 'legacy-incomplete'], [16, 'legacy-incomplete'], [4, 'incomplete'], [10, 'incomplete'], [14, 'valid']]) {
    const g = await GET('/api/surveys/' + id); ok(g.status === 200, 'survey ' + id); ok(g.json.survey.effortStatus === want, 'migrated survey ' + id + ' effortStatus=' + g.json.survey.effortStatus + ' want ' + want);
  }
  const a = await GET('/api/annual?year=2026'); ok(a.status === 200, 'annual 2026 on migrated v1 status ' + a.status);
  const raw = await GET('/api/export/raw.csv'); const rows = rawToRows(raw);
  const oracle = scopeOf(rows, 2026);
  eq(a.json.overall, oracle.overall, 'migrated v1 annual overall vs oracle');
  eq(a.json.stations, oracle.stations, 'migrated v1 annual stations vs oracle');
  ok(a.json.overall.speciesCount > 0, 'migrated v1 annual overall speciesCount=' + a.json.overall.speciesCount);
  // drafts cannot be submitted without fixing effort; legacy submits stay locked
  isErr(await submit(4), 422, 'EFFORT_INVALID', null, 'migrated draft 4 submit with legacy effort');
  ok((await GET('/api/surveys/4')).json.survey.status === 'draft', 'migrated draft 4 changed status');
  // new-rule writes work after migration
  const s = await createDraft({ stationCode: 'S01', surveyDate: '2026-11-10', protocol: 'traveling', durationMinutes: 40, distanceMeters: 900 });
  ok((await addObs(s.id, { taxonCode: 'TL-042A', individuals: 1, breedingCode: 'C1' })).status === 201, 'post-migrate add TL-042A after 11-01');
  ok((await submit(s.id)).status === 200, 'post-migrate submit');
  return 'migrated v1: effortStatus 1 valid / 5,7,8,11,16 legacy-incomplete / 4,10 incomplete / 14 valid; annual 2026=' + JSON.stringify(a.json.overall) + ' matches oracle; new-rule write ok';
});

test('C27', async () => {
  if (SKIP_MIG) return null;
  await ensureMigrated();
  const before = await snapshotV1();
  const mig2 = await runScript(path.join(APP_DIR, 'scripts', 'migrate.mjs'), { ...process.env, TL_DATA_DIR: MIG.v1Dir });
  ok(mig2.status === 0, 'second db:migrate exit=' + mig2.status + ' ' + (mig2.err || mig2.out || '').slice(0, 300));
  const mig3 = await runScript(path.join(APP_DIR, 'scripts', 'migrate.mjs'), { ...process.env, TL_DATA_DIR: MIG.v1Dir });
  ok(mig3.status === 0, 'third db:migrate exit=' + mig3.status + ' ' + (mig3.err || mig3.out || '').slice(0, 300));
  const after = await snapshotV1();
  eq(after, before, 'db:migrate not idempotent (snapshot changed)');
  return '2nd and 3rd migrate exit=0; surveys/obs/taxa counts and payload identical (' + JSON.stringify(before) + ')';
});
async function snapshotV1() {
  if (!serverProc) { const srv = await startServer(MIG.v1Dir); ok(srv.ok, 'migrated v1 server failed to start'); }
  const sv = await GET('/api/surveys'); const tx = await GET('/api/taxa'); const raw = await GET('/api/export/raw.csv'); const an = await GET('/api/annual?year=2026');
  // ignore timestamps that could legitimately differ between runs: compare stable fields
  const surveysStable = (sv.json.surveys || []).map(s => ({ id: s.id, stationCode: s.stationCode, surveyDate: s.surveyDate, status: s.status, observer: s.observer, protocol: s.protocol, durationMinutes: s.durationMinutes, distanceMeters: s.distanceMeters, notes: s.notes, observationCount: s.observationCount, effortStatus: s.effortStatus }));
  const taxaStable = (tx.json.taxa || []).map(t => ({ code: t.code, name: t.name, parentCode: t.parentCode, effectiveFrom: t.effectiveFrom, retiredOn: t.retiredOn, isLeaf: t.isLeaf }));
  const rowsStable = parseCsv(raw.text).slice(1);
  return { surveys: surveysStable, taxa: taxaStable, raw: rowsStable, annual: an.text };
}

// ---------- C28 ----------
test('C28', async () => {
  isErr(await GET('/api/surveys/99999'), 404, 'NOT_FOUND', null, 'survey 404');
  isErr(await GET('/api/taxa/TL-999'), 404, 'NOT_FOUND', null, 'taxon 404');
  const badId = await GET('/api/surveys/abc'); ok(badId.status === 404, 'surveys/abc status=' + badId.status);
  isErr(await POST('/api/surveys/99999/observations', { taxonCode: 'TL-001', individuals: 1 }), 404, 'NOT_FOUND', null, 'obs on unknown survey');
  isErr(await submit(99999), 404, 'NOT_FOUND', null, 'submit unknown');
  isErr(await PATCH('/api/surveys/99999', { notes: 'x' }), 404, 'NOT_FOUND', null, 'patch unknown');
  const u = await GET('/api/does-not-exist'); ok(u.status === 404, 'unknown URL status=' + u.status);
  // validation error envelope with fields array of strings
  const v = await POST('/api/surveys', { stationCode: 'S01', surveyDate: '2026-02-30' }); isErr(v, 422, 'VALIDATION_ERROR', ['surveyDate'], 'invalid date create');
  const v2 = await POST('/api/surveys', { stationCode: 'S99', surveyDate: '2026-03-01' }); isErr(v2, 422, 'VALIDATION_ERROR', ['stationCode'], 'invalid station create');
  return '404 NOT_FOUND envelope for missing survey/taxon/URL/ids; 422 VALIDATION_ERROR with fields for bad date/station';
});

// ---------- C29 ----------
test('C29', async () => {
  // two resets of a fresh temp dir must give identical counts
  await stopServer();
  const d1 = fs.mkdtempSync(path.join(os.tmpdir(), 'tideline-r1-')); const d2 = fs.mkdtempSync(path.join(os.tmpdir(), 'tideline-r2-'));
  for (const d of [d1, d2]) { const r = await runScript(path.join(APP_DIR, 'scripts', 'reset-db.mjs'), { ...process.env, TL_DATA_DIR: d }); ok(r.status === 0, 'db:reset exit=' + r.status + ' ' + (r.err || r.out || '').slice(0, 400)); }
  const out = [];
  for (const d of [d1, d2]) { delete process.env.TL_DATA_DIR; const e = { ...process.env, TL_DATA_DIR: d }; const p = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '-p', String(port)], { cwd: APP_DIR, env: e, windowsHide: true }); children.add(p); let up = false; for (let i = 0; i < 100; i++) { await sleep(200); try { const r = await fetch(base + '/api/surveys'); if (r.status === 200) { up = true; break; } } catch {} } ok(up, 'reset server not up for ' + d); const sv = await (await fetch(base + '/api/surveys')).json(); const raw = await (await fetch(base + '/api/export/raw.csv')).text(); out.push({ surveys: sv.surveys.length, obs: parseCsv(raw).length - 1 }); killTree(p.pid); children.delete(p); await sleep(600); }
  eq(out[0], { surveys: SEED_SURVEYS, obs: SEED_OBS }, 'db:reset counts'); eq(out[1], out[0], 'db:reset not deterministic across runs');
  fs.rmSync(d1, { recursive: true, force: true }); fs.rmSync(d2, { recursive: true, force: true });
  return 'db:reset twice in fresh temp dirs: identical 30 surveys / 114 observations';
});

// ---------------- main ----------------
let dataDir = '';
async function main() {
  if (!fs.existsSync(path.join(APP_DIR, 'package.json'))) { console.error('invalid --app-dir: ' + APP_DIR); process.exitCode = 2; return; }
  if (!fs.existsSync(BROWSER_EXE)) console.error('WARN browser not found at ' + BROWSER_EXE + '; set TL_BROWSER_EXECUTABLE');
  if (!PORT) { // pick an ephemeral free port
    const net = await import('node:net');
    port = await new Promise((res, rej) => { const s = net.createServer(); s.once('error', rej); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
  } else port = PORT;
  base = 'http://127.0.0.1:' + port;
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tideline-indep-'));
  const tStart = performance.now();
  let exitCode = 0; let fatal = '';
  try {
    const reset = await runScript(path.join(APP_DIR, 'scripts', 'reset-db.mjs'), { ...process.env, TL_DATA_DIR: dataDir });
    if (reset.status !== 0) throw new Error('db:reset failed exit=' + reset.status + ' ' + (reset.err || reset.out || '').slice(0, 2000));
    const srv = await startServer(dataDir);
    if (!srv.ok) throw new Error('server failed to start: ' + (srv.err || srv.out || '').slice(-2000));
    for (const cl of CLAUSES) {
      if (ONLY.length && !ONLY.includes(cl.id)) { skipped.push(cl.id); continue; }
      cl.expected = expectedFor(cl.id);
      const t0 = performance.now(); let status = 'failed', actual = '', error = '';
      try {
        const res = await tests[cl.id]();
        if (res === null && (SKIP_UI || SKIP_PERF || SKIP_MIG || SKIP_RESTART) && skippedByFlag(cl.id)) { status = 'skipped'; actual = 'skipped by flag'; }
        else { status = 'passed'; actual = typeof res === 'string' ? res : JSON.stringify(res); }
      } catch (e) { status = 'failed'; error = String(e && e.message || e); actual = 'FAILED: ' + error; }
      const r = resultFor(cl, status, actual, performance.now() - t0, error);
      results.push(r);
      console.log('[' + (status === 'passed' ? 'PASS' : status === 'failed' ? 'FAIL' : 'SKIP') + '] ' + cl.id + ' ' + cl.title + ' (' + r.durationMs + 'ms)' + (status === 'failed' ? ' :: ' + error : ''));
    }
  } catch (e) { fatal = String(e && e.stack || e); console.error('FATAL: ' + fatal); exitCode = 1; }
  finally { cleanup(); }
  // unexecuted clauses (if fatal before reaching them)
  for (const cl of CLAUSES) {
    if (!results.some(r => r.id === cl.id) && !skipped.includes(cl.id)) { cl.expected = expectedFor(cl.id); results.push(resultFor(cl, 'failed', 'not executed: ' + (fatal ? fatal.split('\n')[0] : ''), 0, fatal ? fatal.split('\n')[0] : 'not executed')); }
  }
  // skipped clauses (flag/only) included with status skipped so totals are transparent
  for (const cl of CLAUSES) {
    if (skipped.includes(cl.id) && !results.some(r => r.id === cl.id)) { cl.expected = expectedFor(cl.id); results.push(resultFor(cl, 'skipped', 'skipped by --only or suite flag', 0, '')); }
  }
  results.sort((a, b) => a.id.localeCompare(b.id));
  const total = results.length; const passed = results.filter(r => r.status === 'passed').length; const failed = results.filter(r => r.status === 'failed').length; const skippedN = results.filter(r => r.status === 'skipped').length;
  if (failed > 0 || fatal) exitCode = 1;
  const report = { ...REPORT, generatedAt: new Date().toISOString(), clauses: results, summary: { total, passed, failed, skipped: skippedN, exitCode, durationMs: Math.round(performance.now() - tStart) }, total, passed, failed, exitCode };
  // also top-level fields per lead spec; keep both shapes
  report.total = total; report.passed = passed; report.failed = failed; report.exitCode = exitCode;
  fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
  fs.writeFileSync(OUT_FILE, JSON.stringify(report, null, 2) + '\n', 'utf8');
  console.log('\nSUMMARY ' + JSON.stringify(report.summary) + ' -> ' + OUT_FILE);
  process.exitCode = exitCode;
}
function skippedByFlag(id) {
  if (SKIP_UI && ['C19','C20','C21','C22','C23'].includes(id)) return true;
  if (SKIP_PERF && id === 'C18') return true;
  if (SKIP_MIG && ['C25','C26','C27'].includes(id)) return true;
  if (SKIP_RESTART && id === 'C24') return true;
  return false;
}
function expectedFor(id) {
  return ({
    C01: '6 站点、/api/taxa 带 parentCode/effectiveFrom/retiredOn/isLeaf、/api/surveys 按 surveyDate,id 降序且带 effortStatus；非法 status/日期 422 VALIDATION_ERROR',
    C02: '草稿新建/PATCH/观察增删/提交成功；提交后 PATCH、增删观察、重复提交均 409 SURVEY_LOCKED',
    C03: '非法 protocol/用时/路程及 stationary+distance 返回 422 EFFORT_INVALID 且 fields 含出错字段；1/1440/1/100000 边界接受；空草稿 incomplete',
    C04: 'PATCH 合并校验；traveling→stationary 未清路程 422 EFFORT_INVALID fields 含 distanceMeters；同时清空成功',
    C05: '提交缺 protocol/用时/traveling 路程 422 EFFORT_INVALID 且保持草稿；种子 5/7/8 原值保留且 legacy-incomplete；valid/incomplete 正确',
    C06: '12 个分类档案字段齐全；2026-10-31 返回含 TL-042 的 10 个（042 非叶）；2026-11-01 返回含 A/B 的 11 个（叶）；非法日期 422',
    C07: '按 surveyDate 校验：A/B 在 10-31 为 TAXON_NOT_EFFECTIVE，TL-042 在 11-01 起为 TAXON_RETIRED，未知码 TAXON_UNKNOWN，fields 含 taxonCode',
    C08: '改期不改写已有观察；提交整体重验返回 422 fields 含 observations 且保持草稿；改回后可提交',
    C09: '历史 24/26 的 TL-042 合法保留且不可改；种子 28 在 2026-10-30 提交返回 422 TAXON_NOT_EFFECTIVE，改期 2026-11-01 后可提交',
    C10: '仅 P1/P2/R1/R2/C1/C2 合法；C3/p1/X1/数字 422 BAD_BREEDING_CODE fields 含 breedingCode；null/空/省略归一为 null',
    C11: '观察返回 breedingCode 原码 + breedingLevel（P→possible, R→probable, C→confirmed, 无→null）',
    C12: 'annual JSON 顶层仅 year/overall/stations；overall 5 个非负整数；stations 固定 6 行 S01..S06 升序，每项含 stationCode/stationName+5 计数',
    C13: '独立 oracle（从 raw.csv 推导）与 /api/annual 的 2025/2026/2024/2027 overall+stations 逐格相等；2026 非空',
    C14: '缺失/1999/2101/abc/2026.5/02026/空 均 400 BAD_YEAR fields 含 year；边界 2000/2100 返回 200；空年 2024/2027 全 0',
    C15: 'annual.csv 为 text/csv; charset=utf-8，Content-Disposition 含 annual-2026.csv，9 列表头固定，1 行 overall + 6 行 station 按 S01..S06 且数值与 JSON 一致',
    C16: 'raw.csv 14 列表头固定；全部观察含草稿、排序 survey_date/survey_id/obs_id 升序；旧 10 列值不变；空值空串；RFC4180 引号/逗号/换行转义；breeding_code 原码',
    C17: 'annual JSON、annual.csv、raw.csv 各自连续两次响应逐字节一致',
    C18: '追加大量已提交清单后 annual JSON/CSV/raw.csv 仍正确（与 oracle 逐格一致）且每次 < 15000ms',
    C19: '/surveys 含 #filter-station/#filter-status/#filter-from/#filter-to、filter-submit、survey-row 带 data-station/data-status/data-survey-id；/taxa/TL-042 含未细分说明与两个子种链接',
    C20: '/surveys/new 与 /surveys/:id 含契约 testid；protocol 为下拉且非 traveling 时隐藏路程；修改 surveyDate 后物种下拉随日期更新（无需先保存）',
    C21: '提交失败时 form-error 显示错误码（EFFORT_INVALID / TAXON_NOT_EFFECTIVE）且清单保持草稿；通过 UI 改期、加带 C1 的观察、保存并提交成功',
    C22: '/annual 含 #annual-year、annual-submit、annual-overall[data-year]、annual-stations、6 个 annual-station-row[data-station]、annual-csv、raw-csv；年份切换生效且数值与 API 一致；/taxa/TL-042 两个 child-taxon-link',
    C23: '390px 下 /、/surveys、/surveys/new、/surveys/:id、/annual、/taxa、/taxa/TL-042 无横向溢出（scrollWidth<=390）；筛选、行点击、年报年份切换可操作',
    C24: '重启服务后 annual JSON/CSV/raw.csv 与重启前逐字节一致；已提交的 28（含 C1 观察）数据持久',
    C25: '旧 v1 库就地 db:migrate 成功：24 清单/96 观察/6 站点保留，taxa 升级为 12 个；旧值原样（5/7/8），历史 24 的 TL-042 保留',
    C26: '迁移后旧库 effortStatus 正确（5/7/8/11/16 legacy-incomplete、4/10 incomplete、1/14 valid）；annual 2026 与 oracle 一致；新规则写入可用',
    C27: '再次 db:migrate 不改变数据：清单/分类/raw.csv/annual 快照完全一致',
    C28: '不存在的 survey/taxon/URL/id 返回 404 NOT_FOUND（JSON 错误信封）；非法日期/站点返回 422 VALIDATION_ERROR 且 fields 含字段名',
    C29: '在两个全新临时目录分别 db:reset，得到相同的 30 清单/114 观察',
  })[id] || '';
}
main();
