import { annualCsv, computeAnnual, parseYearValue } from "@/lib/annual";
import { csvResponse, errorResponse } from "@/lib/errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const year = parseYearValue(new URL(request.url).searchParams.get("year"));
    const body = annualCsv(computeAnnual(year));
    return csvResponse(body, `annual-${year}.csv`);
  } catch (error) {
    return errorResponse(error);
  }
}
