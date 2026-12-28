import { errorResponse, jsonResponse, readJson } from "@/lib/errors";
import { addObservation, parseId } from "@/lib/surveys";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const body = await readJson(request);
    const observation = addObservation(parseId(id), body);
    return jsonResponse({ observation }, 201);
  } catch (error) {
    return errorResponse(error);
  }
}
