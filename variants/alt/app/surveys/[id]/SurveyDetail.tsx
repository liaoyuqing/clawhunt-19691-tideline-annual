"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";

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
  effortStatus: "valid" | "incomplete" | "legacy-incomplete";
}

interface ObservationView {
  id: number;
  taxonCode: string;
  taxonName: string;
  individuals: number;
  breedingCode: string | null;
  breedingLevel: string | null;
  note: string;
}

interface Option {
  code: string;
  name: string;
}

const EFFORT_META: Record<string, { text: string; className: string }> = {
  valid: { text: "强度有效", className: "badge badge-submitted" },
  incomplete: { text: "强度待补", className: "badge badge-draft" },
  "legacy-incomplete": { text: "历史缺项", className: "badge badge-legacy" }
};

const BREEDING_LABELS: Record<string, string> = {
  "": "未记录",
  P1: "P1 · 可能（求偶鸣唱）",
  P2: "P2 · 可能（配对）",
  R1: "R1 · 很可能（警戒护域）",
  R2: "R2 · 很可能（营巢）",
  C1: "C1 · 已证实（巢卵或雏）",
  C2: "C2 · 已证实（携食幼鸟）"
};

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
  const { survey, observations, stations } = props;
  const locked = survey.status === "submitted";
  const initialProtocol = survey.protocol === "stationary" || survey.protocol === "traveling" ? survey.protocol : "";
  const [stationCode, setStationCode] = useState(survey.stationCode);
  const [surveyDate, setSurveyDate] = useState(survey.surveyDate);
  const [observer, setObserver] = useState(survey.observer);
  const [protocol, setProtocol] = useState(initialProtocol);
  const [durationMinutes, setDurationMinutes] = useState(survey.durationMinutes === null ? "" : String(survey.durationMinutes));
  const [distanceMeters, setDistanceMeters] = useState(survey.distanceMeters === null ? "" : String(survey.distanceMeters));
  const [notes, setNotes] = useState(survey.notes);
  const [effortError, setEffortError] = useState("");
  const [actionError, setActionError] = useState("");
  const [taxa, setTaxa] = useState<Option[]>(props.taxa);
  const [taxonCode, setTaxonCode] = useState(props.taxa[0]?.code ?? "");
  const [individuals, setIndividuals] = useState("1");
  const [breedingCode, setBreedingCode] = useState("");
  const [obsNote, setObsNote] = useState("");
  const effortMeta = EFFORT_META[survey.effortStatus] ?? EFFORT_META.incomplete;

  useEffect(() => {
    if (locked) return;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(surveyDate)) return;
    let cancelled = false;
    fetch("/api/taxa?date=" + encodeURIComponent(surveyDate))
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled || !data?.taxa) return;
        const next: Option[] = data.taxa.map((t: { code: string; name: string }) => ({ code: t.code, name: t.name }));
        setTaxa(next);
        setTaxonCode((previous) => (next.some((t) => t.code === previous) ? previous : next[0]?.code ?? ""));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [surveyDate, locked]);

  function changeProtocol(value: string) {
    setProtocol(value);
    if (value !== "traveling") setDistanceMeters("");
  }

  async function saveSurvey(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setEffortError("");
    try {
      const res = await fetch("/api/surveys/" + survey.id, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          stationCode,
          surveyDate,
          observer,
          protocol: protocol === "" ? null : protocol,
          durationMinutes: durationMinutes === "" ? null : Number(durationMinutes),
          distanceMeters: protocol === "traveling" && distanceMeters !== "" ? Number(distanceMeters) : null,
          notes
        })
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setEffortError(errorText(data, "保存失败"));
        return;
      }
      router.refresh();
    } catch {
      setEffortError("网络错误，保存失败");
    }
  }

  async function addObservation(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setActionError("");
    try {
      const res = await fetch("/api/surveys/" + survey.id + "/observations", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          taxonCode,
          individuals: Number(individuals),
          breedingCode: breedingCode === "" ? null : breedingCode,
          note: obsNote
        })
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setActionError(errorText(data, "添加失败"));
        return;
      }
      setObsNote("");
      setIndividuals("1");
      setBreedingCode("");
      router.refresh();
    } catch {
      setActionError("网络错误，添加失败");
    }
  }

  async function removeObservation(id: number) {
    setActionError("");
    try {
      const res = await fetch("/api/surveys/" + survey.id + "/observations/" + id, { method: "DELETE" });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setActionError(errorText(data, "删除失败"));
        return;
      }
      router.refresh();
    } catch {
      setActionError("网络错误，删除失败");
    }
  }

  async function submitSurvey() {
    setActionError("");
    try {
      const res = await fetch("/api/surveys/" + survey.id + "/submit", { method: "POST" });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setActionError(errorText(data, "提交失败"));
        return;
      }
      router.refresh();
    } catch {
      setActionError("网络错误，提交失败");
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
          <span data-testid="effort-status" className={effortMeta.className}>{effortMeta.text}</span>
          <Link className="button button-secondary" href="/surveys">返回清单</Link>
        </div>
      </div>
      {survey.effortStatus === "legacy-incomplete" ? (
        <div className="notice" data-testid="legacy-notice">该历史提交的强度字段缺项或越界，原值已保留；它不进入年报正式统计。</div>
      ) : null}

      <form className="card" onSubmit={saveSurvey} aria-label="清单信息">
        <h2 style={{ marginTop: 0 }}>清单信息与强度</h2>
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
            <label htmlFor="detail-protocol">计数方式 (protocol)</label>
            <select id="detail-protocol" data-testid="protocol" value={protocol} disabled={locked} onChange={(e) => changeProtocol(e.target.value)}>
              <option value="">暂未填写</option>
              <option value="stationary">定点计数（stationary）</option>
              <option value="traveling">样线行走（traveling）</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor="detail-duration">用时（分钟，1–1440）</label>
            <input id="detail-duration" data-testid="duration-minutes" type="number" min={1} max={1440} step={1} value={durationMinutes} disabled={locked} onChange={(e) => setDurationMinutes(e.target.value)} />
          </div>
          {protocol === "traveling" || survey.protocol === "traveling" ? (
            <div className="field">
              <label htmlFor="detail-distance">路程（米，1–100000）</label>
              <input id="detail-distance" data-testid="distance-meters" type="number" min={1} max={100000} step={1} value={distanceMeters} disabled={locked || protocol !== "traveling"} onChange={(e) => setDistanceMeters(e.target.value)} />
            </div>
          ) : null}
        </div>
        <p className="muted" style={{ margin: "0.6rem 0 0" }}>规则：stationary 不得填写路程；traveling 的路程为 1–100000 的整数且提交时必填。草稿可暂缺，提交时由服务端整体校验。</p>
        <div className="field" style={{ marginTop: "0.75rem" }}>
          <label htmlFor="detail-notes">备注</label>
          <textarea id="detail-notes" data-testid="survey-notes" value={notes} disabled={locked} onChange={(e) => setNotes(e.target.value)} />
        </div>
        {effortError ? <div className="error-box" role="alert" data-testid="effort-error">{effortError}</div> : null}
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
        {actionError ? <div className="error-box" role="alert" data-testid="form-error">{actionError}</div> : null}
        {!locked ? (
          <form onSubmit={addObservation} aria-label="添加观察" style={{ marginBottom: "0.9rem" }}>
            <div className="grid">
              <div className="field">
                <label htmlFor="obs-taxon">物种（按巡护日期可用）</label>
                <select id="obs-taxon" data-testid="observation-taxon" value={taxonCode} onChange={(e) => setTaxonCode(e.target.value)}>
                  {taxa.map((t) => <option key={t.code} value={t.code}>{t.code} · {t.name}</option>)}
                </select>
              </div>
              <div className="field">
                <label htmlFor="obs-individuals">个体数</label>
                <input id="obs-individuals" data-testid="observation-individuals" type="number" min={1} max={10000} value={individuals} onChange={(e) => setIndividuals(e.target.value)} required />
              </div>
              <div className="field">
                <label htmlFor="obs-breeding">繁殖证据</label>
                <select id="obs-breeding" data-testid="observation-breeding" value={breedingCode} onChange={(e) => setBreedingCode(e.target.value)}>
                  {Object.entries(BREEDING_LABELS).map(([value, label]) => (
                    <option key={value} value={value}>{label}</option>
                  ))}
                </select>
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
              <tr><th>物种</th><th>个体数</th><th>繁殖证据</th><th>备注</th><th>操作</th></tr>
            </thead>
            <tbody>
              {observations.map((o) => (
                <tr key={o.id} data-testid="observation-row" data-observation-id={o.id} data-taxon={o.taxonCode} data-breeding-code={o.breedingCode ?? ""}>
                  <td>{o.taxonCode} · {o.taxonName}</td>
                  <td>{o.individuals}</td>
                  <td>{o.breedingCode ? o.breedingCode + " · " + (o.breedingLevel ?? "") : "未记录"}</td>
                  <td>{o.note}</td>
                  <td>{!locked ? <button type="button" className="danger" data-testid={"delete-observation-" + o.id} onClick={() => removeObservation(o.id)}>删除</button> : <span className="muted">已锁定</span>}</td>
                </tr>
              ))}
              {observations.length === 0 ? <tr><td colSpan={5} className="muted">还没有观察记录</td></tr> : null}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
