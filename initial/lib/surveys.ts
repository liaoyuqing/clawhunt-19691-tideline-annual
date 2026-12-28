import { all, get, run } from "./db";
import { ApiError } from "./errors";
import type { ObservationRow, RawRow, StationRow, SurveyRow, SurveyStatus, TaxonRow } from "./types";
import { optionalInteger, optionalNote, optionalString, validateSurveyDate } from "./validation";

export interface SurveyView {
  id: number;
  stationCode: string;
  stationName: string;
  surveyDate: string;
  status: SurveyStatus;
  observer: string;
  protocol: string | null;
  durationMinutes: number | null;
  distanceMeters: number | null;
  notes: string;
  createdAt: string;
  submittedAt: string | null;
  observationCount: number;
}

export interface ObservationView {
  id: number;
  surveyId: number;
  taxonCode: string;
  taxonName: string;
  individuals: number;
  note: string;
  createdAt: string;
}

export interface TaxonView {
  code: string;
  name: string;
  groupName: string;
  description: string;
}

const SURVEY_SELECT =
  "SELECT s.*, st.name AS station_name, (SELECT COUNT(*) FROM observations o WHERE o.survey_id = s.id) AS observation_count FROM surveys s JOIN stations st ON st.code = s.station_code";

const OBSERVATION_SELECT =
  "SELECT o.*, t.name AS taxon_name FROM observations o JOIN taxa t ON t.code = o.taxon_code";

function toSurveyView(row: SurveyRow): SurveyView {
  return {
    id: row.id,
    stationCode: row.station_code,
    stationName: row.station_name,
    surveyDate: row.survey_date,
    status: row.status,
    observer: row.observer,
    protocol: row.protocol,
    durationMinutes: row.duration_minutes,
    distanceMeters: row.distance_meters,
    notes: row.notes,
    createdAt: row.created_at,
    submittedAt: row.submitted_at,
    observationCount: Number(row.observation_count)
  };
}

function toObservationView(row: ObservationRow): ObservationView {
  return {
    id: row.id,
    surveyId: row.survey_id,
    taxonCode: row.taxon_code,
    taxonName: row.taxon_name,
    individuals: row.individuals,
    note: row.note,
    createdAt: row.created_at
  };
}

export function listStations(): StationRow[] {
  return all<StationRow>("SELECT * FROM stations ORDER BY code");
}

export function requireStation(code: string): StationRow {
  const station = get<StationRow>("SELECT * FROM stations WHERE code = ?", code);
  if (!station) throw new ApiError(422, "VALIDATION_ERROR", "站点不存在", ["stationCode"]);
  return station;
}

export function listTaxa(date?: string): TaxonView[] {
  void date;
  return all<TaxonRow>("SELECT * FROM taxa ORDER BY code").map((t) => ({
    code: t.code,
    name: t.name,
    groupName: t.group_name,
    description: t.description
  }));
}

export function requireTaxon(code: string): TaxonRow {
  const taxon = get<TaxonRow>("SELECT * FROM taxa WHERE code = ?", code);
  if (!taxon) throw new ApiError(404, "NOT_FOUND", "物种不存在", ["code"]);
  return taxon;
}

export function listSurveys(filters: { station?: string | null; status?: string | null; from?: string | null; to?: string | null }): SurveyView[] {
  const where: string[] = [];
  const params: (string | number | null)[] = [];
  if (filters.station) {
    where.push("s.station_code = ?");
    params.push(filters.station);
  }
  if (filters.status) {
    if (filters.status !== "draft" && filters.status !== "submitted") {
      throw new ApiError(422, "VALIDATION_ERROR", "status 只能为 draft 或 submitted", ["status"]);
    }
    where.push("s.status = ?");
    params.push(filters.status);
  }
  if (filters.from) {
    validateSurveyDate(filters.from);
    where.push("s.survey_date >= ?");
    params.push(filters.from);
  }
  if (filters.to) {
    validateSurveyDate(filters.to);
    where.push("s.survey_date <= ?");
    params.push(filters.to);
  }
  const sql = SURVEY_SELECT + (where.length ? " WHERE " + where.join(" AND ") : "") + " ORDER BY s.survey_date DESC, s.id DESC";
  return all<SurveyRow>(sql, ...params).map(toSurveyView);
}

export function getSurveyRow(id: number): SurveyRow {
  const row = get<SurveyRow>(SURVEY_SELECT + " WHERE s.id = ?", id);
  if (!row) throw new ApiError(404, "NOT_FOUND", "清单不存在", ["id"]);
  return row;
}

export function getSurveyDetail(id: number): { survey: SurveyView; observations: ObservationView[] } {
  const survey = toSurveyView(getSurveyRow(id));
  const observations = all<ObservationRow>(OBSERVATION_SELECT + " WHERE o.survey_id = ? ORDER BY o.id", id).map(toObservationView);
  return { survey, observations };
}

export function parseId(raw: string): number {
  if (!/^\d+$/.test(raw)) throw new ApiError(404, "NOT_FOUND", "资源不存在");
  const id = Number(raw);
  if (!Number.isSafeInteger(id) || id <= 0) throw new ApiError(404, "NOT_FOUND", "资源不存在");
  return id;
}

export function createSurvey(body: Record<string, unknown>): SurveyView {
  const stationCode = typeof body.stationCode === "string" ? body.stationCode.trim() : "";
  if (!stationCode) throw new ApiError(422, "VALIDATION_ERROR", "stationCode 必填", ["stationCode"]);
  requireStation(stationCode);
  const surveyDate = validateSurveyDate(body.surveyDate);
  const notes = optionalNote(body.notes) ?? "";
  const observer = optionalString(body.observer, "observer", "观察员", 60) ?? "未署名巡护员";
  const protocol = optionalString(body.protocol, "protocol", "计数方式", 60) ?? null;
  const duration = optionalInteger(body.durationMinutes, "durationMinutes", "用时") ?? null;
  const distance = optionalInteger(body.distanceMeters, "distanceMeters", "路程") ?? null;
  const now = new Date().toISOString();
  const result = run(
    "INSERT INTO surveys (station_code, survey_date, status, observer, protocol, duration_minutes, distance_meters, notes, created_at) VALUES (?, ?, 'draft', ?, ?, ?, ?, ?, ?)",
    stationCode, surveyDate, observer, protocol, duration, distance, notes, now
  );
  return toSurveyView(getSurveyRow(result.lastInsertRowid));
}

export function updateSurvey(id: number, body: Record<string, unknown>): SurveyView {
  const current = getSurveyRow(id);
  if (current.status === "submitted") throw new ApiError(409, "SURVEY_LOCKED", "已提交清单不可修改", ["id"]);
  let stationCode = current.station_code;
  if (body.stationCode !== undefined) {
    if (typeof body.stationCode !== "string" || body.stationCode.trim() === "") {
      throw new ApiError(422, "VALIDATION_ERROR", "stationCode 必填", ["stationCode"]);
    }
    stationCode = body.stationCode.trim();
    requireStation(stationCode);
  }
  const surveyDate = body.surveyDate !== undefined ? validateSurveyDate(body.surveyDate) : current.survey_date;
  const notes = optionalNote(body.notes) ?? current.notes;
  const observerInput = optionalString(body.observer, "observer", "观察员", 60);
  const observer = observerInput === undefined ? current.observer : observerInput ?? "未署名巡护员";
  const protocolInput = optionalString(body.protocol, "protocol", "计数方式", 60);
  const protocol = protocolInput === undefined ? current.protocol : protocolInput;
  const durationInput = optionalInteger(body.durationMinutes, "durationMinutes", "用时");
  const duration = durationInput === undefined ? current.duration_minutes : durationInput;
  const distanceInput = optionalInteger(body.distanceMeters, "distanceMeters", "路程");
  const distance = distanceInput === undefined ? current.distance_meters : distanceInput;
  run(
    "UPDATE surveys SET station_code = ?, survey_date = ?, observer = ?, protocol = ?, duration_minutes = ?, distance_meters = ?, notes = ? WHERE id = ?",
    stationCode, surveyDate, observer, protocol, duration, distance, notes, id
  );
  return toSurveyView(getSurveyRow(id));
}

export function addObservation(surveyId: number, body: Record<string, unknown>): ObservationView {
  const survey = getSurveyRow(surveyId);
  if (survey.status === "submitted") throw new ApiError(409, "SURVEY_LOCKED", "已提交清单不可增删观察", ["id"]);
  const taxonCode = typeof body.taxonCode === "string" ? body.taxonCode.trim() : "";
  if (!taxonCode) throw new ApiError(422, "VALIDATION_ERROR", "taxonCode 必填", ["taxonCode"]);
  requireTaxon(taxonCode);
  if (typeof body.individuals !== "number" || !Number.isInteger(body.individuals) || body.individuals < 1 || body.individuals > 10000) {
    throw new ApiError(422, "VALIDATION_ERROR", "individuals 需为 1-10000 的整数", ["individuals"]);
  }
  const note = optionalNote(body.note, "note", 500) ?? "";
  const result = run(
    "INSERT INTO observations (survey_id, taxon_code, individuals, note, created_at) VALUES (?, ?, ?, ?, ?)",
    surveyId, taxonCode, body.individuals, note, new Date().toISOString()
  );
  const row = get<ObservationRow>(OBSERVATION_SELECT + " WHERE o.id = ?", result.lastInsertRowid);
  if (!row) throw new ApiError(500, "INTERNAL_ERROR", "观察写入失败");
  return toObservationView(row);
}

export function deleteObservation(surveyId: number, observationId: number): void {
  const survey = getSurveyRow(surveyId);
  if (survey.status === "submitted") throw new ApiError(409, "SURVEY_LOCKED", "已提交清单不可增删观察", ["id"]);
  const existing = get<ObservationRow>("SELECT o.*, t.name AS taxon_name FROM observations o JOIN taxa t ON t.code = o.taxon_code WHERE o.id = ? AND o.survey_id = ?", observationId, surveyId);
  if (!existing) throw new ApiError(404, "NOT_FOUND", "观察记录不存在", ["observationId"]);
  run("DELETE FROM observations WHERE id = ?", observationId);
}

export function submitSurvey(id: number): SurveyView {
  const survey = getSurveyRow(id);
  if (survey.status === "submitted") throw new ApiError(409, "SURVEY_LOCKED", "清单已提交", ["id"]);
  run("UPDATE surveys SET status = 'submitted', submitted_at = ? WHERE id = ?", new Date().toISOString(), id);
  return toSurveyView(getSurveyRow(id));
}

export function rawRows(): RawRow[] {
  return all<RawRow>(
    "SELECT s.id AS survey_id, s.station_code, s.survey_date, s.status, s.observer, o.taxon_code, t.name AS taxon_name, o.individuals, o.note AS observation_note, s.notes AS survey_note, s.protocol, s.duration_minutes, s.distance_meters FROM surveys s JOIN observations o ON o.survey_id = s.id JOIN taxa t ON t.code = o.taxon_code ORDER BY s.survey_date, s.id, o.id"
  );
}

export function observationsForTaxon(code: string): Array<{ surveyId: number; surveyDate: string; stationCode: string; stationName: string; individuals: number; note: string }> {
  return all<{ survey_id: number; survey_date: string; station_code: string; station_name: string; individuals: number; note: string }>(
    "SELECT s.id AS survey_id, s.survey_date, s.station_code, st.name AS station_name, o.individuals, o.note FROM observations o JOIN surveys s ON s.id = o.survey_id JOIN stations st ON st.code = s.station_code WHERE o.taxon_code = ? ORDER BY s.survey_date DESC, o.id DESC LIMIT 50",
    code
  ).map((row) => ({
    surveyId: row.survey_id,
    surveyDate: row.survey_date,
    stationCode: row.station_code,
    stationName: row.station_name,
    individuals: row.individuals,
    note: row.note
  }));
}
