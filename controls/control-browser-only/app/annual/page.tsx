import Link from "next/link";
import { computeAnnual, parseYearValue, type AnnualReport } from "@/lib/annual";

export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function AnnualPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const rawYear = typeof sp.year === "string" && sp.year !== "" ? sp.year : String(new Date().getUTCFullYear());
  let report: AnnualReport | null = null;
  let error = "";
  try {
    report = computeAnnual(parseYearValue(rawYear));
  } catch (err) {
    error = err instanceof Error ? err.message : "年份参数不合法";
  }
  return (
    <>
      <div className="page-head">
        <div>
          <h1>观测年报</h1>
          <p className="muted">只统计已提交、强度有效且巡护日期在该年的清单；繁殖等级按物种取最高级，互斥计入。</p>
        </div>
        <div className="pill-row">
          <a className="button button-secondary" data-testid="annual-csv" href={`/api/annual.csv?year=${encodeURIComponent(rawYear)}`}>下载年度 CSV</a>
          <a className="button button-secondary" data-testid="raw-csv" href="/api/export/raw.csv">下载原始 CSV</a>
        </div>
      </div>
      <form className="card" method="get" action="/annual" aria-label="年报年份">
        <div className="grid">
          <div className="field">
            <label htmlFor="annual-year">统计年份</label>
            <input id="annual-year" data-testid="annual-year" name="year" type="number" min={2000} max={2100} step={1} defaultValue={rawYear} />
          </div>
          <div className="field" style={{ justifyContent: "flex-end" }}>
            <button type="submit" data-testid="annual-submit">重算年报</button>
          </div>
        </div>
      </form>
      {error ? <div className="error-box" role="alert">{error}</div> : null}
      {report ? (
        <>
          <h2>{report.year} 年 · 全体</h2>
          <div className="stat-grid" data-testid="annual-overall" data-year={report.year} data-species-count={report.overall.speciesCount}>
            <div className="stat-card"><div className="label">有效叶种数</div><div className="value" data-field="speciesCount">{report.overall.speciesCount}</div></div>
            <div className="stat-card"><div className="label">可能繁殖</div><div className="value" data-field="possible">{report.overall.possible}</div></div>
            <div className="stat-card"><div className="label">很可能繁殖</div><div className="value" data-field="probable">{report.overall.probable}</div></div>
            <div className="stat-card"><div className="label">已证实繁殖</div><div className="value" data-field="confirmed">{report.overall.confirmed}</div></div>
            <div className="stat-card"><div className="label">未细分复合记录</div><div className="value" data-field="compositeRecords">{report.overall.compositeRecords}</div></div>
          </div>
          <h2>分站点</h2>
          <div className="table-wrap">
            <table data-testid="annual-stations">
              <thead>
                <tr><th>站点</th><th>有效叶种数</th><th>可能</th><th>很可能</th><th>已证实</th><th>未细分复合记录</th></tr>
              </thead>
              <tbody>
                {report.stations.map((station) => (
                  <tr key={station.stationCode} data-testid="annual-station-row" data-station={station.stationCode}>
                    <td>{station.stationCode} · {station.stationName}</td>
                    <td>{station.speciesCount}</td>
                    <td>{station.possible}</td>
                    <td>{station.probable}</td>
                    <td>{station.confirmed}</td>
                    <td>{station.compositeRecords}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="muted" style={{ marginTop: "0.8rem" }}>口径：TL-042 复合群及其子种拆分的生效日按巡护日期判断；未细分复合记录不计入叶种数，也不计入繁殖分级种数。年度数据每次请求实时重算。</p>
        </>
      ) : null}
    </>
  );
}
