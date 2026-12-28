import { csvEscape, toCsv } from "@/lib/csv";
import { csvResponse, errorResponse } from "@/lib/errors";
import { rawRows } from "@/lib/surveys";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const RAW_HEADER = [
  "survey_id",
  "station_code",
  "survey_date",
  "status",
  "observer",
  "taxon_code",
  "taxon_name",
  "individuals",
  "observation_note",
  "survey_note"
];

export async function GET() {
  try {
    const rows = rawRows().map((r) => [
      r.survey_id,
      r.station_code,
      r.survey_date,
      r.status,
      r.observer,
      r.taxon_code,
      r.taxon_name,
      r.individuals,
      r.observation_note,
      r.survey_note
    ]);
    return csvResponse(toCsv(RAW_HEADER, rows), "raw.csv");
  } catch (error) {
    return errorResponse(error);
  }
}

void csvEscape;