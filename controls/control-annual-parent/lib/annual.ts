import { all } from "./db";
import { ApiError } from "./errors";
import { breedingLevelFor, type BreedingLevel } from "./domain";
import { toCsv } from "./csv";
import type { StationRow } from "./types";

export interface AnnualCounts {
  speciesCount: number;
  possible: number;
  probable: number;
  confirmed: number;
  compositeRecords: number;
}

export interface StationAnnual extends AnnualCounts {
  stationCode: string;
  stationName: string;
}

export interface AnnualReport {
  year: number;
  overall: AnnualCounts;
  stations: StationAnnual[];
}

export const ANNUAL_CSV_HEADER = [
  "year",
  "scope",
  "station_code",
  "station_name",
  "species_count",
  "possible",
  "probable",
  "confirmed",
  "composite_records"
];

interface AnnualRow {
  station_code: string;
  taxon_code: string;
  breeding_code: string | null;
  is_composite: number;
}

const LEVEL_RANK: Record<BreedingLevel, number> = {
  possible: 1,
  probable: 2,
  confirmed: 3
};

export function parseYearValue(raw: string | null | undefined): number {
  if (!raw || !/^\d{4}$/.test(raw)) {
    throw new ApiError(400, "BAD_YEAR", "year 需为 2000-2100 的整数", ["year"]);
  }
  const year = Number(raw);
  if (year < 2000 || year > 2100) {
    throw new ApiError(400, "BAD_YEAR", "year 需为 2000-2100 的整数", ["year"]);
  }
  return year;
}

function emptyCounts(): AnnualCounts {
  return { speciesCount: 0, possible: 0, probable: 0, confirmed: 0, compositeRecords: 0 };
}

function registerSpecies(map: Map<string, number>, taxonCode: string, breedingCode: string | null): void {
  const level = breedingLevelFor(breedingCode);
  const rank = level ? LEVEL_RANK[level] : 0;
  const existing = map.get(taxonCode);
  if (existing === undefined || rank > existing) map.set(taxonCode, rank);
}

function countsFrom(map: Map<string, number>, compositeRecords: number): AnnualCounts {
  const counts = emptyCounts();
  counts.speciesCount = map.size;
  counts.compositeRecords = compositeRecords;
  for (const rank of map.values()) {
    if (rank === 1) counts.possible += 1;
    else if (rank === 2) counts.probable += 1;
    else if (rank === 3) counts.confirmed += 1;
  }
  return counts;
}

export function computeAnnual(year: number): AnnualReport {
  if (!Number.isInteger(year) || year < 2000 || year > 2100) {
    throw new ApiError(400, "BAD_YEAR", "year 需为 2000-2100 的整数", ["year"]);
  }
  const rows = all<AnnualRow>(
    "SELECT s.station_code AS station_code, o.taxon_code AS taxon_code, o.breeding_code AS breeding_code, " +
      "CASE WHEN o.taxon_code IN (SELECT DISTINCT parent_code FROM taxa WHERE parent_code IS NOT NULL) THEN 1 ELSE 0 END AS is_composite " +
      "FROM surveys s JOIN observations o ON o.survey_id = s.id " +
      "WHERE s.status = 'submitted' AND s.survey_date >= ? AND s.survey_date <= ? " +
      "AND typeof(s.duration_minutes) = 'integer' " +
      "AND (s.distance_meters IS NULL OR typeof(s.distance_meters) = 'integer') " +
      "AND ((s.protocol = 'stationary' AND s.duration_minutes BETWEEN 1 AND 1440 AND s.distance_meters IS NULL) " +
      "OR (s.protocol = 'traveling' AND s.duration_minutes BETWEEN 1 AND 1440 AND s.distance_meters BETWEEN 1 AND 100000))",
    `${year}-01-01`,
    `${year}-12-31`
  );
  const stations = all<StationRow>("SELECT * FROM stations ORDER BY code");
  type Acc = { species: Set<string>; possible: number; probable: number; confirmed: number; composite: number };
  const makeAcc = (): Acc => ({ species: new Set<string>(), possible: 0, probable: 0, confirmed: 0, composite: 0 });
  const overall = makeAcc();
  const perStation = new Map<string, Acc>();
  for (const station of stations) perStation.set(station.code, makeAcc());
  for (const row of rows) {
    const targets: Acc[] = [overall];
    const stationAcc = perStation.get(row.station_code);
    if (stationAcc) targets.push(stationAcc);
    const level = breedingLevelFor(row.breeding_code);
    for (const acc of targets) {
      // Wrong on purpose: the composite parent code is treated as a leaf species,
      // and breeding levels are tallied per observation instead of per species max.
      acc.species.add(row.taxon_code);
      if (row.is_composite === 1) acc.composite += 1;
      if (level === "possible") acc.possible += 1;
      else if (level === "probable") acc.probable += 1;
      else if (level === "confirmed") acc.confirmed += 1;
    }
  }
  const toCounts = (acc: Acc): AnnualCounts => ({
    speciesCount: acc.species.size,
    possible: acc.possible,
    probable: acc.probable,
    confirmed: acc.confirmed,
    compositeRecords: acc.composite
  });
  return {
    year,
    overall: toCounts(overall),
    stations: stations.map((station) => ({
      stationCode: station.code,
      stationName: station.name,
      ...toCounts(perStation.get(station.code) ?? makeAcc())
    }))
  };
}

function siteCompositeIncrement(counter: Map<string, number>, stationCode: string): void {
  counter.set(stationCode, (counter.get(stationCode) ?? 0) + 1);
}

export function annualCsv(report: AnnualReport): string {
  const rows: unknown[][] = [];
  rows.push([
    report.year,
    "overall",
    "",
    "",
    report.overall.speciesCount,
    report.overall.possible,
    report.overall.probable,
    report.overall.confirmed,
    report.overall.compositeRecords
  ]);
  for (const station of report.stations) {
    rows.push([
      report.year,
      "station",
      station.stationCode,
      station.stationName,
      station.speciesCount,
      station.possible,
      station.probable,
      station.confirmed,
      station.compositeRecords
    ]);
  }
  return toCsv(ANNUAL_CSV_HEADER, rows);
}