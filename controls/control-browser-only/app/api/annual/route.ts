import { computeAnnual, parseYearValue } from "@/lib/annual";
import { errorResponse, jsonResponse } from "@/lib/errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const year = parseYearValue(new URL(request.url).searchParams.get("year"));
    return jsonResponse(computeAnnual(year));
  } catch (error) {
    return errorResponse(error);
  }
}
