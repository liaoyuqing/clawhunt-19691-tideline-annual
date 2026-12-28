"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

interface StationOption {
  code: string;
  name: string;
}

export default function NewSurveyForm({ stations }: { stations: StationOption[] }) {
  const router = useRouter();
  const [stationCode, setStationCode] = useState(stations[0]?.code ?? "");
  const [surveyDate, setSurveyDate] = useState("");
  const [protocol, setProtocol] = useState("");
  const [durationMinutes, setDurationMinutes] = useState("");
  const [distanceMeters, setDistanceMeters] = useState("");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  function changeProtocol(value: string) {
    setProtocol(value);
    if (value !== "traveling") setDistanceMeters("");
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setSaving(true);
    try {
      const res = await fetch("/api/surveys", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          stationCode,
          surveyDate,
          protocol: protocol === "" ? null : protocol,
          durationMinutes: durationMinutes === "" ? null : Number(durationMinutes),
          distanceMeters: protocol === "traveling" && distanceMeters !== "" ? Number(distanceMeters) : null,
          notes
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const code = data?.error?.code ? data.error.code + "：" : "";
        setError(code + (data?.error?.message ?? "保存失败"));
        return;
      }
      router.push("/surveys/" + data.survey.id);
    } catch {
      setError("网络错误，保存失败");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="card" onSubmit={onSubmit} aria-label="新建清单">
      <div className="grid">
        <div className="field">
          <label htmlFor="new-station">站点</label>
          <select id="new-station" data-testid="survey-station" value={stationCode} onChange={(e) => setStationCode(e.target.value)}>
            {stations.map((s) => <option key={s.code} value={s.code}>{s.code} · {s.name}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor="new-date">巡护日期</label>
          <input id="new-date" data-testid="survey-date" type="date" value={surveyDate} onChange={(e) => setSurveyDate(e.target.value)} required />
          <span className="muted">分类生效日按此日期判断，而非录入日期。</span>
        </div>
        <div className="field">
          <label htmlFor="new-protocol">计数方式 (protocol)</label>
          <select id="new-protocol" data-testid="protocol" value={protocol} onChange={(e) => changeProtocol(e.target.value)}>
            <option value="">暂未填写</option>
            <option value="stationary">定点计数（stationary）</option>
            <option value="traveling">样线行走（traveling）</option>
          </select>
        </div>
        <div className="field">
          <label htmlFor="new-duration">用时（分钟，1–1440）</label>
          <input id="new-duration" data-testid="duration-minutes" type="number" min={1} max={1440} step={1} value={durationMinutes} onChange={(e) => setDurationMinutes(e.target.value)} />
        </div>
        {protocol === "traveling" ? (
          <div className="field">
            <label htmlFor="new-distance">路程（米，1–100000）</label>
            <input id="new-distance" data-testid="distance-meters" type="number" min={1} max={100000} step={1} value={distanceMeters} onChange={(e) => setDistanceMeters(e.target.value)} />
          </div>
        ) : null}
      </div>
      <p className="muted" style={{ margin: "0.6rem 0 0" }}>草稿可暂缺强度字段；提交时 protocol 与用时必填，traveling 还需路程，stationary 不得填写路程。</p>
      <div className="field" style={{ marginTop: "0.75rem" }}>
        <label htmlFor="new-notes">备注</label>
        <textarea id="new-notes" data-testid="survey-notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
      </div>
      {error ? <div className="error-box" role="alert" data-testid="form-error">{error}</div> : null}
      <div className="actions" style={{ marginTop: "0.9rem" }}>
        <button type="submit" data-testid="save-survey" disabled={saving}>{saving ? "保存中…" : "保存草稿"}</button>
      </div>
    </form>
  );
}
