import { errorResponse, jsonResponse } from "@/lib/errors";
import { parseId, submitSurvey } from "@/lib/surveys";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const survey = submitSurvey(parseId(id));
    return jsonResponse({ survey });
  } catch (error) {
    return errorResponse(error);
  }
}
