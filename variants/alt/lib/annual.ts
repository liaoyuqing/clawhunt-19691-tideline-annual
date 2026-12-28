import { all, get } from "./db";
import { ApiError } from "./errors";
import { csvEscape } from "./csv";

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
  "year", "scope", "station_code", "station_name", "species_count",
  "possible", "probable", "confirmed", "composite_records"
];

interface OverallRow {
  species_count: number;
  possible: number;
  probable: number;
  confirmed: number;
  composite_records: number;
}

interface StationRow {
  station_code: string;
  station_name: string;
  species_count: number;
  possible: number;
  probable: number;
  confirmed: number;
  composite_records: number;
}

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

function counts(row: OverallRow): AnnualCounts {
  return {
    speciesCount: Number(row.species_count),
    possible: Number(row.possible),
    probable: Number(row.probable),
    confirmed: Number(row.confirmed),
    compositeRecords: Number(row.composite_records)
  };
}

// The alternate solution pushes all filtering, deduplication and level-max logic
// into SQLite views and CTEs. It shares only the HTTP contract with the reference.
export function computeAnnual(year: number): AnnualReport {
  if (!Number.isInteger(year) || year < 2000 || year > 2100) {
    throw new ApiError(400, "BAD_YEAR", "year 需为 2000-2100 的整数", ["year"]);
  }
  const from = `${year}-01-01`;
  const to = `${year}-12-31`;
  const overallRow = get<OverallRow>(
    `WITH entries AS (
       SELECT * FROM v_annual_entries WHERE survey_date >= ? AND survey_date <= ?
     ),
     leaf_levels AS (
       SELECT taxon_code, MAX(breeding_rank) AS max_rank
       FROM entries WHERE is_composite = 0 GROUP BY taxon_code
     ),
     leaf_counts AS (
       SELECT COUNT(*) AS species_count,
              COALESCE(SUM(CASE WHEN max_rank = 1 THEN 1 ELSE 0 END), 0) AS possible,
              COALESCE(SUM(CASE WHEN max_rank = 2 THEN 1 ELSE 0 END), 0) AS probable,
              COALESCE(SUM(CASE WHEN max_rank = 3 THEN 1 ELSE 0 END), 0) AS confirmed
       FROM leaf_levels
     ),
     composite_counts AS (
       SELECT COUNT(*) AS composite_records FROM entries WHERE is_composite = 1
     )
     SELECT leaf_counts.species_count, leaf_counts.possible, leaf_counts.probable, leaf_counts.confirmed,
            composite_counts.composite_records
     FROM leaf_counts CROSS JOIN composite_counts`,
    from, to
  );
  if (!overallRow) throw new ApiError(500, "INTERNAL_ERROR", "年报聚合失败");
  const stationRows = all<StationRow>(
    `WITH entries AS (
       SELECT * FROM v_annual_entries WHERE survey_date >= ? AND survey_date <= ?
     ),
     leaf_levels AS (
       SELECT station_code, taxon_code, MAX(breeding_rank) AS max_rank
       FROM entries WHERE is_composite = 0 GROUP BY station_code, taxon_code
     ),
     leaf_counts AS (
       SELECT station_code, COUNT(*) AS species_count,
              SUM(CASE WHEN max_rank = 1 THEN 1 ELSE 0 END) AS possible,
              SUM(CASE WHEN max_rank = 2 THEN 1 ELSE 0 END) AS probable,
              SUM(CASE WHEN max_rank = 3 THEN 1 ELSE 0 END) AS confirmed
       FROM leaf_levels GROUP BY station_code
     ),
     composite_counts AS (
       SELECT station_code, COUNT(*) AS composite_records
       FROM entries WHERE is_composite = 1 GROUP BY station_code
     )
     SELECT st.code AS station_code, st.name AS station_name,
            COALESCE(lc.species_count, 0) AS species_count,
            COALESCE(lc.possible, 0) AS possible,
            COALESCE(lc.probable, 0) AS probable,
            COALESCE(lc.confirmed, 0) AS confirmed,
            COALESCE(cc.composite_records, 0) AS composite_records
     FROM stations st
     LEFT JOIN leaf_counts lc ON lc.station_code = st.code
     LEFT JOIN composite_counts cc ON cc.station_code = st.code
     ORDER BY st.code`,
    from, to
  );
  return {
    year,
    overall: counts(overallRow),
    stations: stationRows.map((row) => ({
      stationCode: row.station_code,
      stationName: row.station_name,
      ...counts(row)
    }))
  };
}

export function annualCsv(report: AnnualReport): string {
  const lines: string[] = [ANNUAL_CSV_HEADER.join(",")];
  const make = (scope: string, station: StationAnnual | null, c: AnnualCounts): string =>
    [report.year, scope, station?.stationCode ?? "", station?.stationName ?? "", c.speciesCount, c.possible, c.probable, c.confirmed, c.compositeRecords]
      .map(csvEscape)
      .join(",");
  lines.push(make("overall", null, report.overall));
  for (const station of report.stations) lines.push(make("station", station, station));
  return lines.join("\n") + "\n";
}
