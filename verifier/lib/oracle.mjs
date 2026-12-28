import { assert, assertEqual, parseCsv } from "./harness.mjs";

export const OLD_RAW_HEADER = [
  "survey_id", "station_code", "survey_date", "status", "observer",
  "taxon_code", "taxon_name", "individuals", "observation_note", "survey_note"
];
export const NEW_RAW_SUFFIX = ["protocol", "duration_minutes", "distance_meters", "breeding_code"];
export const RAW_HEADER = [...OLD_RAW_HEADER, ...NEW_RAW_SUFFIX];
export const ANNUAL_HEADER = [
  "year", "scope", "station_code", "station_name", "species_count",
  "possible", "probable", "confirmed", "composite_records"
];

function intOrNull(value) {
  if (value === undefined || value === null) return null;
  const text = String(value).trim();
  if (text === "") return null;
  if (!/^-?\d+$/.test(text)) return Number.NaN;
  return Number(text);
}

export function effortIsValid(row) {
  const duration = intOrNull(row.duration_minutes);
  const distance = intOrNull(row.distance_meters);
  if (!Number.isInteger(duration) || duration < 1 || duration > 1440) return false;
  if (row.protocol === "stationary") return distance === null;
  if (row.protocol === "traveling") {
    return Number.isInteger(distance) && distance >= 1 && distance <= 100000;
  }
  return false;
}

function breedingRank(code) {
  if (!code) return 0;
  if (code[0] === "P") return 1;
  if (code[0] === "R") return 2;
  if (code[0] === "C") return 3;
  return 0;
}

export function compositeCodesFromTaxa(taxa) {
  const codes = new Set();
  for (const taxon of taxa) {
    if (taxon.parentCode) codes.add(taxon.parentCode);
    if (taxon.isLeaf === false) codes.add(taxon.code);
  }
  return codes;
}

export function expectedAnnualFromRaw(rawText, year, stations, compositeCodes) {
  const { header, objects } = csvObjectsSafe(rawText);
  for (const column of ["survey_id", "station_code", "survey_date", "status", "taxon_code", "protocol", "duration_minutes", "distance_meters", "breeding_code"]) {
    assert(header.includes(column), `raw.csv is missing column ${column}`);
  }
  const scopes = new Map();
  const composite = new Map();
  const ensure = (key) => {
    if (!scopes.has(key)) scopes.set(key, new Map());
    if (!composite.has(key)) composite.set(key, 0);
  };
  for (const station of stations) ensure(station.code);
  ensure("__overall__");
  for (const row of objects) {
    if (row.status !== "submitted") continue;
    if (!String(row.survey_date).startsWith(String(year) + "-")) continue;
    if (!effortIsValid(row)) continue;
    for (const key of [row.station_code, "__overall__"]) {
      ensure(key);
      if (compositeCodes.has(row.taxon_code)) {
        composite.set(key, composite.get(key) + 1);
        continue;
      }
      const rank = breedingRank(row.breeding_code);
      const map = scopes.get(key);
      const previous = map.get(row.taxon_code);
      if (previous === undefined || rank > previous) map.set(row.taxon_code, rank);
    }
  }
  const counts = (key) => {
    const map = scopes.get(key) ?? new Map();
    const result = { speciesCount: map.size, possible: 0, probable: 0, confirmed: 0, compositeRecords: composite.get(key) ?? 0 };
    for (const rank of map.values()) {
      if (rank === 1) result.possible += 1;
      else if (rank === 2) result.probable += 1;
      else if (rank === 3) result.confirmed += 1;
    }
    return result;
  };
  const sortedStations = [...stations].sort((a, b) => a.code.localeCompare(b.code));
  return {
    year,
    overall: counts("__overall__"),
    stations: sortedStations.map((station) => ({
      stationCode: station.code,
      stationName: station.name,
      ...counts(station.code)
    }))
  };
}

function csvObjectsSafe(text) {
  const { header, rows } = parseCsv(text);
  const objects = rows.map((cells) => {
    const row = {};
    header.forEach((name, index) => { row[name] = cells[index]; });
    return row;
  });
  return { header, rows, objects };
}

export function pickAnnual(report) {
  assert(report && typeof report === "object", "annual report must be an object");
  const pickCounts = (value) => ({
    speciesCount: value.speciesCount,
    possible: value.possible,
    probable: value.probable,
    confirmed: value.confirmed,
    compositeRecords: value.compositeRecords
  });
  assert(Array.isArray(report.stations), "annual.stations must be an array");
  return {
    year: report.year,
    overall: pickCounts(report.overall),
    stations: report.stations.map((station) => ({
      stationCode: station.stationCode,
      stationName: station.stationName,
      ...pickCounts(station)
    }))
  };
}

export function expectedAnnualCsvRows(report) {
  const rows = [[
    String(report.year), "overall", "", "",
    String(report.overall.speciesCount), String(report.overall.possible), String(report.overall.probable),
    String(report.overall.confirmed), String(report.overall.compositeRecords)
  ]];
  for (const station of report.stations) {
    rows.push([
      String(report.year), "station", station.stationCode, station.stationName,
      String(station.speciesCount), String(station.possible), String(station.probable),
      String(station.confirmed), String(station.compositeRecords)
    ]);
  }
  return rows;
}

export async function readStations(http) {
  const res = await http.get("/api/stations");
  assertEqual(res.status, 200, "GET /api/stations status");
  assert(Array.isArray(res.json?.stations), "stations payload missing");
  return res.json.stations;
}

export async function readTaxa(http) {
  const res = await http.get("/api/taxa");
  assertEqual(res.status, 200, "GET /api/taxa status");
  assert(Array.isArray(res.json?.taxa), "taxa payload missing");
  return res.json.taxa;
}

export async function oracleAnnual(http, year) {
  const raw = await http.get("/api/export/raw.csv");
  assertEqual(raw.status, 200, "raw.csv status for oracle");
  const stations = await readStations(http);
  const taxa = await readTaxa(http);
  return expectedAnnualFromRaw(raw.text, year, stations, compositeCodesFromTaxa(taxa));
}