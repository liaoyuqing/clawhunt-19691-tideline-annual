import { notFound } from "next/navigation";
import SurveyDetail from "./SurveyDetail";
import { getSurveyDetail, listStations, listTaxa, parseId } from "@/lib/surveys";

export const dynamic = "force-dynamic";

export default async function SurveyDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  let detail;
  try {
    detail = getSurveyDetail(parseId(id));
  } catch {
    notFound();
  }
  const stations = listStations().map((s) => ({ code: s.code, name: s.name }));
  const taxa = listTaxa(detail.survey.surveyDate).map((t) => ({ code: t.code, name: t.name }));
  return (
    <SurveyDetail
      key={detail.survey.id}
      survey={detail.survey}
      observations={detail.observations}
      stations={stations}
      taxa={taxa}
    />
  );
}
