import { errorResponse, jsonResponse } from "@/lib/errors";
import { deleteObservation, parseId } from "@/lib/surveys";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string; obsId: string }> }) {
  try {
    const { id, obsId } = await params;
    deleteObservation(parseId(id), parseId(obsId));
    return jsonResponse({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
}
