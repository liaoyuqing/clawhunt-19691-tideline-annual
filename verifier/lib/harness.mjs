export class CheckError extends Error {
  constructor(message) {
    super(message);
    this.name = "CheckError";
  }
}

export function assert(condition, message) {
  if (!condition) throw new CheckError(message);
}

export function assertEqual(actual, expected, message) {
  if (actual !== expected) {
    throw new CheckError(`${message}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

export function stableStringify(value) {
  if (Array.isArray(value)) return "[" + value.map(stableStringify).join(",") + "]";
  if (value && typeof value === "object") {
    return "{" + Object.keys(value).sort().map((key) => JSON.stringify(key) + ":" + stableStringify(value[key])).join(",") + "}";
  }
  return JSON.stringify(value);
}

export function assertDeepEqual(actual, expected, message) {
  const a = stableStringify(actual);
  const e = stableStringify(expected);
  if (a !== e) throw new CheckError(`${message}: expected ${e.slice(0, 1400)}, got ${a.slice(0, 1400)}`);
}

export function assertStatus(res, expected, label) {
  if (res.status !== expected) {
    throw new CheckError(`${label}: expected HTTP ${expected}, got ${res.status}: ${String(res.text).slice(0, 400)}`);
  }
}

export function errorBody(res) {
  let body = null;
  try { body = JSON.parse(res.text); } catch { return null; }
  return body && body.error ? body.error : null;
}

export function assertApiError(res, expectedStatus, expectedCode, label, requiredFields = []) {
  assertStatus(res, expectedStatus, label);
  const error = errorBody(res);
  assert(error, `${label}: response has no error object`);
  assertEqual(error.code, expectedCode, `${label}: error.code`);
  assert(Array.isArray(error.fields), `${label}: error.fields must be an array`);
  for (const field of requiredFields) {
    assert(error.fields.includes(field), `${label}: error.fields must include ${field}, got ${JSON.stringify(error.fields)}`);
  }
  assert(typeof error.message === "string" && error.message.length > 0, `${label}: error.message must be non-empty`);
}

export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function parseCsv(text) {
  const src = String(text).replace(/^\uFEFF/, "");
  const rows = [];
  let row = [];
  let field = "";
  let inQuotes = false;
  for (let i = 0; i < src.length; i += 1) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') { field += '"'; i += 1; }
        else inQuotes = false;
      } else field += ch;
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field); field = "";
    } else if (ch === "\n") {
      row.push(field); field = ""; rows.push(row); row = [];
    } else if (ch === "\r") {
      if (src[i + 1] === "\n") i += 1;
      row.push(field); field = ""; rows.push(row); row = [];
    } else {
      field += ch;
    }
  }
  if (field !== "" || row.length > 0) { row.push(field); rows.push(row); }
  assert(!inQuotes, "CSV has an unterminated quoted field");
  if (rows.length === 0) return { header: [], rows: [] };
  const header = rows[0];
  const data = rows.slice(1).filter((r) => !(r.length === 1 && r[0] === ""));
  for (const r of data) {
    assert(r.length === header.length, `CSV row width mismatch: header ${header.length}, row ${r.length}`);
  }
  return { header, rows: data };
}

export function csvObjects(text) {
  const { header, rows } = parseCsv(text);
  const objects = rows.map((cells) => {
    const obj = {};
    header.forEach((name, index) => { obj[name] = cells[index]; });
    return obj;
  });
  return { header, rows, objects };
}

export function createHttp(getBaseUrl) {
  async function request(method, path, body) {
    const headers = {};
    const init = { method, headers, cache: "no-store", redirect: "manual" };
    if (body !== undefined) {
      headers["content-type"] = "application/json";
      init.body = typeof body === "string" ? body : JSON.stringify(body);
    }
    const res = await fetch(getBaseUrl() + path, init);
    const text = await res.text();
    let json = null;
    try { json = text === "" ? null : JSON.parse(text); } catch { json = null; }
    return { status: res.status, headers: res.headers, text, json };
  }
  return {
    request,
    get: (path) => request("GET", path),
    post: (path, body) => request("POST", path, body === undefined ? {} : body),
    patch: (path, body) => request("PATCH", path, body),
    del: (path) => request("DELETE", path)
  };
}
