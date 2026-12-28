import { errorResponse, jsonResponse } from "@/lib/errors";
import { getTaxonDetail } from "@/lib/surveys";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_request: Request, { params }: { params: Promise<{ code: string }> }) {
  try {
    const { code } = await params;
    return jsonResponse(getTaxonDetail(code));
  } catch (error) {
    return errorResponse(error);
  }
}
