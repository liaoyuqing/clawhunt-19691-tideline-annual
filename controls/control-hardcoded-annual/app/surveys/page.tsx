import Link from "next/link";
import { listStations, listSurveys, type SurveyView } from "@/lib/surveys";

export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function pick(value: string | string[] | undefined): string {
  return typeof value === "string" ? value : "";
}

function effortLabel(status: SurveyView["effortStatus"]): { text: string; className: string } {
  if (status === "valid") return { text: "强度有效", className: "badge badge-submitted" };
  if (status === "legacy-incomplete") return { text: "历史缺项", className: "badge badge-legacy" };
  return { text: "强度待补", className: "badge badge-draft" };
}

export default async function SurveysPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const station = pick(sp.station);
  const status = pick(sp.status);
  const from = pick(sp.from);
  const to = pick(sp.to);
  const stations = listStations();
  let surveys: SurveyView[] = [];
  let error = "";
  try {
    surveys = listSurveys({ station, status, from, to });
  } catch (err) {
    error = err instanceof Error ? err.message : "筛选条件不合法";
  }
  return (
    <>
      <div className="page-head">
        <div>
          <h1>观测清单</h1>
          <p className="muted">按站点、状态和日期筛选巡护记录；草稿可继续补充观察，提交后进入历史。</p>
        </div>
        <Link className="button" href="/surveys/new">新建清单</Link>
      </div>
      <form className="card" method="get" action="/surveys" aria-label="筛选清单">
        <div className="grid">
          <div className="field">
            <label htmlFor="filter-station">站点</label>
            <select id="filter-station" name="station" defaultValue={station}>
              <option value="">全部站点</option>
              {stations.map((s) => (
                <option key={s.code} value={s.code}>{s.code} · {s.name}</option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="filter-status">状态</label>
            <select id="filter-status" name="status" defaultValue={status}>
              <option value="">全部状态</option>
              <option value="draft">草稿</option>
              <option value="submitted">已提交</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor="filter-from">起始日期</label>
            <input id="filter-from" name="from" type="date" defaultValue={from} />
          </div>
          <div className="field">
            <label htmlFor="filter-to">结束日期</label>
            <input id="filter-to" name="to" type="date" defaultValue={to} />
          </div>
        </div>
        <div className="actions" style={{ marginTop: "0.75rem" }}>
          <button type="submit" data-testid="filter-submit">筛选</button>
          <Link className="button button-secondary" href="/surveys">重置</Link>
        </div>
      </form>
      {error ? <div className="error-box" role="alert">{error}</div> : null}
      <p className="muted" data-testid="survey-count">共 {surveys.length} 条清单</p>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>日期</th>
              <th>站点</th>
              <th>观察员</th>
              <th>状态</th>
              <th>强度</th>
              <th>观察条数</th>
              <th>备注</th>
              <th>操作</th>
            </tr>
          </thead>
          <tbody>
            {surveys.map((s) => {
              const effort = effortLabel(s.effortStatus);
              return (
                <tr key={s.id} data-testid="survey-row" data-survey-id={s.id} data-station={s.stationCode} data-status={s.status} data-effort-status={s.effortStatus}>
                  <td>{s.surveyDate}</td>
                  <td>{s.stationCode} · {s.stationName}</td>
                  <td>{s.observer}</td>
                  <td>
                    <span className={s.status === "submitted" ? "badge badge-submitted" : "badge badge-draft"}>
                      {s.status === "submitted" ? "已提交" : "草稿"}
                    </span>
                  </td>
                  <td><span className={effort.className} data-testid="row-effort-status">{effort.text}</span></td>
                  <td>{s.observationCount}</td>
                  <td>{s.notes}</td>
                  <td><Link href={`/surveys/${s.id}`}>查看</Link></td>
                </tr>
              );
            })}
            {surveys.length === 0 && !error ? (
              <tr><td colSpan={8} className="muted">没有符合条件的清单</td></tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </>
  );
}
