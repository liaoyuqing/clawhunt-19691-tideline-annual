"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

interface SurveyView {
  id: number;
  stationCode: string;
  stationName: string;
  surveyDate: string;
  status: "draft" | "submitted";
  observer: string;
  protocol: string | null;
  durationMinutes: number | null;
  distanceMeters: number | null;
  notes: string;
  observationCount: number;
}

interface ObservationView {
  id: number;
  taxonCode: string;
  taxonName: string;
  individuals: number;
  note: string;
}

interface Option {
  code: string;
  name: string;
}

function errorText(data: { error?: { code?: string; message?: string } } | null, fallback: string): string {
  if (data?.error?.code) return data.error.code + "：" + (data.error.message ?? "");
  return fallback;
}

export default function SurveyDetail(props: {
  survey: SurveyView;
  observations: ObservationView[];
  stations: Option[];
  taxa: Option[];
}) {
  const router = useRouter();
  const { survey, observations, stations, taxa } = props;
  const locked = survey.status === "submitted";
  const [stationCode, setStationCode] = useState(survey.stationCode);
  const [surveyDate, setSurveyDate] = useState(survey.surveyDate);
  const [observer, setObserver] = useState(survey.observer);
  const [protocol, setProtocol] = useState(survey.protocol ?? "");
  const [durationMinutes, setDurationMinutes] = useState(survey.durationMinutes === null ? "" : String(survey.durationMinutes));
  const [distanceMeters, setDistanceMeters] = useState(survey.distanceMeters === null ? "" : String(survey.distanceMeters));
  const [notes, setNotes] = useState(survey.notes);
  const [error, setError] = useState("");
  const [obsError, setObsError] = useState("");
  const [taxonCode, setTaxonCode] = useState(taxa[0]?.code ?? "");
  const [individuals, setIndividuals] = useState("1");
  const [obsNote, setObsNote] = useState("");

  async function saveSurvey(event?: FormEvent<HTMLFormElement>) {
    if (event) event.preventDefault();
    setError("");
    try {
      const res = await fetch("/api/surveys/" + survey.id, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          stationCode,
          surveyDate,
          observer,
          protocol: protocol.trim() === "" ? null : protocol.trim(),
          durationMinutes: durationMinutes === "" ? null : Number(durationMinutes),
          distanceMeters: distanceMeters === "" ? null : Number(distanceMeters),
          notes
        })
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setError(errorText(data, "保存失败"));
        return;
      }
      router.refresh();
    } catch {
      setError("网络错误，保存失败");
    }
  }

  async function addObservation(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setObsError("");
    try {
      const res = await fetch("/api/surveys/" + survey.id + "/observations", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ taxonCode, individuals: Number(individuals), note: obsNote })
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setObsError(errorText(data, "添加失败"));
        return;
      }
      setObsNote("");
      setIndividuals("1");
      router.refresh();
    } catch {
      setObsError("网络错误，添加失败");
    }
  }

  async function removeObservation(id: number) {
    setObsError("");
    try {
      const res = await fetch("/api/surveys/" + survey.id + "/observations/" + id, { method: "DELETE" });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setObsError(errorText(data, "删除失败"));
        return;
      }
      router.refresh();
    } catch {
      setObsError("网络错误，删除失败");
    }
  }

  async function submitSurvey() {
    setObsError("");
    try {
      const res = await fetch("/api/surveys/" + survey.id + "/submit", { method: "POST" });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setObsError(errorText(data, "提交失败"));
        return;
      }
      router.refresh();
    } catch {
      setObsError("网络错误，提交失败");
    }
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1>清单 #{survey.id} · {survey.stationName}</h1>
          <p className="muted">巡护日期 {survey.surveyDate} · 观察员 {survey.observer}</p>
        </div>
        <div className="pill-row">
          <span data-testid="survey-status" className={locked ? "badge badge-submitted" : "badge badge-draft"}>{locked ? "已提交" : "草稿"}</span>
          <Link className="button button-secondary" href="/surveys">返回清单</Link>
        </div>
      </div>

      <form className="card" onSubmit={saveSurvey} aria-label="清单信息">
        <h2 style={{ marginTop: 0 }}>清单信息</h2>
        <div className="grid">
          <div className="field">
            <label htmlFor="detail-station">站点</label>
            <select id="detail-station" data-testid="survey-station" value={stationCode} disabled={locked} onChange={(e) => setStationCode(e.target.value)}>
              {stations.map((s) => <option key={s.code} value={s.code}>{s.code} · {s.name}</option>)}
            </select>
          </div>
          <div className="field">
            <label htmlFor="detail-date">巡护日期</label>
            <input id="detail-date" data-testid="survey-date" type="date" value={surveyDate} disabled={locked} onChange={(e) => setSurveyDate(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="detail-observer">观察员</label>
            <input id="detail-observer" type="text" value={observer} disabled={locked} onChange={(e) => setObserver(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="detail-protocol">计数方式（旧版自由填写）</label>
            <input id="detail-protocol" data-testid="protocol" type="text" value={protocol} disabled={locked} onChange={(e) => setProtocol(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="detail-duration">用时（分钟）</label>
            <input id="detail-duration" data-testid="duration-minutes" type="number" value={durationMinutes} disabled={locked} onChange={(e) => setDurationMinutes(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="detail-distance">路程（米）</label>
            <input id="detail-distance" data-testid="distance-meters" type="number" value={distanceMeters} disabled={locked} onChange={(e) => setDistanceMeters(e.target.value)} />
          </div>
        </div>
        <div className="field" style={{ marginTop: "0.75rem" }}>
          <label htmlFor="detail-notes">备注</label>
          <textarea id="detail-notes" data-testid="survey-notes" value={notes} disabled={locked} onChange={(e) => setNotes(e.target.value)} />
        </div>
        {error ? <div className="error-box" role="alert" data-testid="form-error">{error}</div> : null}
        {!locked ? (
          <div className="actions" style={{ marginTop: "0.8rem" }}>
            <button type="submit" data-testid="save-effort">保存修改</button>
          </div>
        ) : null}
      </form>

      <section className="card" aria-label="观察记录">
        <div className="row-between">
          <h2 style={{ marginTop: 0 }}>观察记录（{observations.length}）</h2>
          {!locked ? <button type="button" className="secondary" data-testid="submit-survey" onClick={submitSurvey}>提交清单</button> : null}
        </div>
        {obsError ? <div className="error-box" role="alert" data-testid="form-error">{obsError}</div> : null}
        {!locked ? (
          <form onSubmit={addObservation} aria-label="添加观察" style={{ marginBottom: "0.9rem" }}>
            <div className="grid">
              <div className="field">
                <label htmlFor="obs-taxon">物种</label>
                <select id="obs-taxon" data-testid="observation-taxon" value={taxonCode} onChange={(e) => setTaxonCode(e.target.value)}>
                  {taxa.map((t) => <option key={t.code} value={t.code}>{t.code} · {t.name}</option>)}
                </select>
              </div>
              <div className="field">
                <label htmlFor="obs-individuals">个体数</label>
                <input id="obs-individuals" data-testid="observation-individuals" type="number" min={1} max={10000} value={individuals} onChange={(e) => setIndividuals(e.target.value)} required />
              </div>
              <div className="field">
                <label htmlFor="obs-note">观察备注</label>
                <input id="obs-note" data-testid="observation-note" type="text" value={obsNote} onChange={(e) => setObsNote(e.target.value)} />
              </div>
            </div>
            <div className="actions" style={{ marginTop: "0.7rem" }}>
              <button type="submit" data-testid="add-observation">添加观察</button>
            </div>
          </form>
        ) : null}
        <div className="table-wrap">
          <table>
            <thead>
              <tr><th>物种</th><th>个体数</th><th>备注</th><th>操作</th></tr>
            </thead>
            <tbody>
              {observations.map((o) => (
                <tr key={o.id} data-testid="observation-row" data-observation-id={o.id} data-taxon={o.taxonCode}>
                  <td>{o.taxonCode} · {o.taxonName}</td>
                  <td>{o.individuals}</td>
                  <td>{o.note}</td>
                  <td>{!locked ? <button type="button" className="danger" data-testid={"delete-observation-" + o.id} onClick={() => removeObservation(o.id)}>删除</button> : <span className="muted">已锁定</span>}</td>
                </tr>
              ))}
              {observations.length === 0 ? <tr><td colSpan={4} className="muted">还没有观察记录</td></tr> : null}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
