import { errorResponse, jsonResponse, readJson } from "@/lib/errors";
import { createSurvey, listSurveys } from "@/lib/surveys";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    const surveys = listSurveys({
      station: params.get("station"),
      status: params.get("status"),
      from: params.get("from"),
      to: params.get("to")
    });
    return jsonResponse({ surveys });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const body = await readJson(request);
    const survey = createSurvey(body);
    return jsonResponse({ survey }, 201);
  } catch (error) {
    return errorResponse(error);
  }
}
