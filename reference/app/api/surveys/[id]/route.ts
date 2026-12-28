import { errorResponse, jsonResponse, readJson } from "@/lib/errors";
import { getSurveyDetail, parseId, updateSurvey } from "@/lib/surveys";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    return jsonResponse(getSurveyDetail(parseId(id)));
  } catch (error) {
    return errorResponse(error);
  }
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const body = await readJson(request);
    const survey = updateSurvey(parseId(id), body);
    return jsonResponse({ survey });
  } catch (error) {
    return errorResponse(error);
  }
}
