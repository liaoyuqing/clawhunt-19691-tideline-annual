import Link from "next/link";
import { notFound } from "next/navigation";
import { get } from "@/lib/db";
import type { TaxonRow } from "@/lib/types";
import { observationsForTaxon } from "@/lib/surveys";

export const dynamic = "force-dynamic";

export default async function TaxonDetailPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const taxon = get<TaxonRow>("SELECT * FROM taxa WHERE code = ?", code);
  if (!taxon) notFound();
  const observations = observationsForTaxon(code);
  return (
    <>
      <div className="page-head">
        <div>
          <h1>{taxon.code} · {taxon.name}</h1>
          <p className="muted">类群：{taxon.group_name}</p>
        </div>
        <Link className="button button-secondary" href="/taxa">返回物种档案</Link>
      </div>
      <div className="card">
        <p>{taxon.description}</p>
      </div>
      <h2>最近观察记录（{observations.length}）</h2>
      <div className="table-wrap">
        <table>
          <thead><tr><th>日期</th><th>站点</th><th>清单</th><th>个体数</th><th>备注</th></tr></thead>
          <tbody>
            {observations.map((o, index) => (
              <tr key={o.surveyId + "-" + index}>
                <td>{o.surveyDate}</td>
                <td>{o.stationCode} · {o.stationName}</td>
                <td><Link href={`/surveys/${o.surveyId}`}>#{o.surveyId}</Link></td>
                <td>{o.individuals}</td>
                <td>{o.note}</td>
              </tr>
            ))}
            {observations.length === 0 ? <tr><td colSpan={5} className="muted">暂无观察记录</td></tr> : null}
          </tbody>
        </table>
      </div>
    </>
  );
}
