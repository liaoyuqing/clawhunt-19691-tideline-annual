import { errorResponse, jsonResponse } from "@/lib/errors";
import { listTaxa } from "@/lib/surveys";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const date = new URL(request.url).searchParams.get("date") ?? undefined;
    return jsonResponse({ taxa: listTaxa(date) });
  } catch (error) {
    return errorResponse(error);
  }
}
