import { errorResponse, jsonResponse } from "@/lib/errors";
import { observationsForTaxon, requireTaxon } from "@/lib/surveys";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_request: Request, { params }: { params: Promise<{ code: string }> }) {
  try {
    const { code } = await params;
    const taxon = requireTaxon(code);
    return jsonResponse({
      taxon: { code: taxon.code, name: taxon.name, groupName: taxon.group_name, description: taxon.description },
      observations: observationsForTaxon(code)
    });
  } catch (error) {
    return errorResponse(error);
  }
}
