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
  const overallMap = new Map<string, number>();
  const stationMaps = new Map<string, Map<string, number>>();
  const stationComposite = new Map<string, number>();
  for (const station of stations) {
    stationMaps.set(station.code, new Map<string, number>());
    stationComposite.set(station.code, 0);
  }
  let overallComposite = 0;
  for (const row of rows) {
    if (row.is_composite === 1) {
      overallComposite += 1;
      siteCompositeIncrement(stationComposite, row.station_code);
      continue;
    }
    registerSpecies(overallMap, row.taxon_code, row.breeding_code);
    const map = stationMaps.get(row.station_code);
    if (map) registerSpecies(map, row.taxon_code, row.breeding_code);
  }
  return {
    year,
    overall: countsFrom(overallMap, overallComposite),
    stations: stations.map((station) => ({
      stationCode: station.code,
      stationName: station.name,
      ...countsFrom(stationMaps.get(station.code) ?? new Map<string, number>(), stationComposite.get(station.code) ?? 0)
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
