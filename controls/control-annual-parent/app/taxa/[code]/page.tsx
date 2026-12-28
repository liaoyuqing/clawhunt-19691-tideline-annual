import Link from "next/link";
import { notFound } from "next/navigation";
import { getTaxonDetail } from "@/lib/surveys";

export const dynamic = "force-dynamic";

export default async function TaxonDetailPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  let detail;
  try {
    detail = getTaxonDetail(code);
  } catch {
    notFound();
  }
  const { taxon, children, observations } = detail;
  return (
    <>
      <div className="page-head">
        <div>
          <h1>{taxon.code} · {taxon.name}</h1>
          <p className="muted">类群：{taxon.groupName}</p>
        </div>
        <Link className="button button-secondary" href="/taxa">返回物种档案</Link>
      </div>
      <div className="card">
        <p>{taxon.description}</p>
        <ul className="muted" style={{ paddingLeft: "1.1rem", margin: "0.4rem 0 0" }}>
          <li>生效期：{taxon.effectiveFrom ? "自 " + taxon.effectiveFrom + " 起" : "长期"}{taxon.retiredOn ? "，自 " + taxon.retiredOn + " 起停用" : "，现行有效"}</li>
          {!taxon.isLeaf ? <li>复合群：含拆分后子种，年报不计入叶种数；历史观察列入未细分复合记录。</li> : <li>叶种：计入有效叶种数。</li>}
          {taxon.parentCode ? <li>拆分自 <Link href={`/taxa/${taxon.parentCode}`}>{taxon.parentCode}</Link></li> : null}
        </ul>
        {children.length > 0 ? (
          <div className="pill-row" style={{ marginTop: "0.6rem" }}>
            {children.map((child) => (
              <Link key={child.code} className="button button-secondary" data-testid="child-taxon-link" href={`/taxa/${child.code}`}>{child.code} · {child.name}</Link>
            ))}
          </div>
        ) : null}
      </div>
      <h2>最近观察记录（{observations.length}）</h2>
      <div className="table-wrap">
        <table>
          <thead><tr><th>日期</th><th>站点</th><th>清单</th><th>个体数</th><th>繁殖证据</th><th>备注</th></tr></thead>
          <tbody>
            {observations.map((o, index) => (
              <tr key={o.surveyId + "-" + index}>
                <td>{o.surveyDate}</td>
                <td>{o.stationCode} · {o.stationName}</td>
                <td><Link href={`/surveys/${o.surveyId}`}>#{o.surveyId}</Link></td>
                <td>{o.individuals}</td>
                <td>{o.breedingCode ?? "—"}</td>
                <td>{o.note}</td>
              </tr>
            ))}
            {observations.length === 0 ? <tr><td colSpan={6} className="muted">暂无观察记录</td></tr> : null}
          </tbody>
        </table>
      </div>
    </>
  );
}
