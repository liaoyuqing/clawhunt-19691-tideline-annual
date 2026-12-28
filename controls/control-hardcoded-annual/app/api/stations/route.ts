import { errorResponse, jsonResponse } from "@/lib/errors";
import { listStations } from "@/lib/surveys";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return jsonResponse({ stations: listStations() });
  } catch (error) {
    return errorResponse(error);
  }
}
