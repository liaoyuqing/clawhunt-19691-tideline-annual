import { assert, assertEqual, assertDeepEqual, assertStatus, parseCsv } from "../lib/harness.mjs";
import { RAW_HEADER, OLD_RAW_HEADER } from "../lib/oracle.mjs";
import { createDraft, addObservation, getSurvey } from "../lib/factories.mjs";

async function allSurveys(ctx) {
  const res = await ctx.http.get("/api/surveys");
  assertStatus(res, 200, "GET /api/surveys");
  return res.json.surveys;
}

export default {
  id: "csv",
  title: "原始导出兼容与 CSV 细节",
  tests: [
    {
      id: "csv-raw-header-order", name: "raw.csv 列序固定", kind: "business",
      expected: "raw.csv 表头精确为旧 10 列 + protocol,duration_minutes,distance_meters,breeding_code",
      async run(ctx) {
        const res = await ctx.http.get("/api/export/raw.csv");
        assertStatus(res, 200, "raw.csv");
        assert(String(res.headers.get("content-type") ?? "").includes("text/csv"), "raw.csv content-type");
        assert(String(res.headers.get("content-disposition") ?? "").includes("raw.csv"), "raw.csv content-disposition");
        const { header } = parseCsv(res.text);
        assertDeepEqual(header, RAW_HEADER, "raw.csv header");
        for (let i = 0; i < OLD_RAW_HEADER.length; i += 1) assertEqual(header[i], OLD_RAW_HEADER[i], `old column ${i}`);
        return `raw.csv ${header.length} columns in required order`;
      }
    },
    {
      id: "csv-raw-matches-api", name: "raw.csv 行与接口数据一致", kind: "business",
      expected: "raw.csv 每个观察一行；抽样的旧 10 列与清单详情一致；新 4 列与详情一致",
      async run(ctx) {
        const raw = await ctx.http.get("/api/export/raw.csv");
        assertStatus(raw, 200, "raw.csv");
        const { header, rows } = parseCsv(raw.text);
        const index = Object.fromEntries(header.map((name, i) => [name, i]));
        const surveys = await allSurveys(ctx);
        const withObs = surveys.filter((s) => s.observationCount > 0);
        const totalObs = surveys.reduce((sum, s) => sum + s.observationCount, 0);
        assertEqual(rows.length, totalObs, "raw data row count equals total observation count");
        const samples = [withObs[0], withObs[Math.floor(withObs.length / 3)], withObs[Math.floor((withObs.length * 2) / 3)], withObs[withObs.length - 1], withObs.find((s) => s.id === 8)].filter(Boolean);
        const seen = new Set();
        for (const sample of samples) {
          if (seen.has(sample.id)) continue;
          seen.add(sample.id);
          const detail = await getSurvey(ctx.http, sample.id);
          const rawForSurvey = rows.filter((r) => Number(r[index.survey_id]) === sample.id);
          assertEqual(rawForSurvey.length, detail.observations.length, `raw rows for survey ${sample.id}`);
          const byObs = new Map([...detail.observations].sort((a, b) => a.id - b.id).map((o, i) => [i, o]));
          rawForSurvey.forEach((r, i) => {
            const obs = byObs.get(i);
            assert(obs, `matching observation #${i} for survey ${sample.id}`);
            assertEqual(r[index.station_code], detail.survey.stationCode, "station_code");
            assertEqual(r[index.survey_date], detail.survey.surveyDate, "survey_date");
            assertEqual(r[index.status], detail.survey.status, "status");
            assertEqual(r[index.observer], detail.survey.observer, "observer");
            assertEqual(r[index.taxon_code], obs.taxonCode, "taxon_code");
            assertEqual(r[index.taxon_name], obs.taxonName, "taxon_name");
            assertEqual(r[index.individuals], String(obs.individuals), "individuals");
            assertEqual(r[index.observation_note], obs.note, "observation_note");
            assertEqual(r[index.survey_note], detail.survey.notes, "survey_note");
            assertEqual(r[index.protocol], detail.survey.protocol ?? "", "protocol");
            assertEqual(r[index.duration_minutes], detail.survey.durationMinutes === null ? "" : String(detail.survey.durationMinutes), "duration_minutes");
            assertEqual(r[index.distance_meters], detail.survey.distanceMeters === null ? "" : String(detail.survey.distanceMeters), "distance_meters");
            assertEqual(r[index.breeding_code], obs.breedingCode ?? "", "breeding_code");
          });
        }
        return `rows=${rows.length}, sampledSurveys=${seen.size}, all match API`;
      }
    },
    {
      id: "csv-raw-quoting", name: "含逗号/引号/换行的字段", kind: "business",
      expected: "带逗号、双引号、换行的备注经 CSV 转义后可被标准解析器还原；草稿行仍保留；breeding_code 原码保留",
      async run(ctx) {
        const surveyNote = "含逗号,引号\"与\n换行";
        const obsNote = "观察,备注\"甲\"\n次行";
        const survey = await createDraft(ctx.http, { surveyDate: "2026-06-07", protocol: "stationary", durationMinutes: 60, distanceMeters: null, notes: surveyNote });
        await addObservation(ctx.http, survey.id, { taxonCode: "TL-001", individuals: 2, breedingCode: "P1", note: obsNote });
        const raw = await ctx.http.get("/api/export/raw.csv");
        assertStatus(raw, 200, "raw.csv");
        const { header, rows } = parseCsv(raw.text);
        const index = Object.fromEntries(header.map((name, i) => [name, i]));
        const row = rows.find((r) => Number(r[index.survey_id]) === survey.id);
        assert(row, "quoted row must exist");
        assertEqual(row[index.status], "draft", "draft row status");
        assertEqual(row[index.survey_note], surveyNote, "survey note round-trip");
        assertEqual(row[index.observation_note], obsNote, "observation note round-trip");
        assertEqual(row[index.breeding_code], "P1", "breeding code round-trip");
        return "quoted fields round-trip; draft row retained";
      }
    },
    {
      id: "csv-raw-count-and-legacy", name: "raw.csv 总行数与旧值", kind: "business",
      expected: "raw.csv 行数等于全部清单观察数之和；草稿与已提交都在；种子 8 的 2000/0 原值保留；种子 24 的 TL-042 行仍在",
      async run(ctx) {
        const raw = await ctx.http.get("/api/export/raw.csv");
        assertStatus(raw, 200, "raw.csv");
        const { header, rows } = parseCsv(raw.text);
        const index = Object.fromEntries(header.map((name, i) => [name, i]));
        const surveys = await allSurveys(ctx);
        const totalObs = surveys.reduce((sum, s) => sum + s.observationCount, 0);
        assertEqual(rows.length, totalObs, "raw row count");
        const draftIds = new Set(surveys.filter((s) => s.status === "draft").map((s) => s.id));
        const rawSurveyIds = new Set(rows.map((r) => Number(r[index.survey_id])));
        for (const id of [4, 10, 14, 19]) assert(draftIds.has(id) && rawSurveyIds.has(id), `seed draft ${id} must remain in raw.csv`);
        const legacyRow = rows.find((r) => Number(r[index.survey_id]) === 8);
        assert(legacyRow, "seed 8 row");
        assertEqual(legacyRow[index.protocol], "traveling", "seed 8 protocol");
        assertEqual(legacyRow[index.duration_minutes], "2000", "seed 8 duration raw");
        assertEqual(legacyRow[index.distance_meters], "0", "seed 8 distance raw");
        assert(rows.some((r) => Number(r[index.survey_id]) === 24 && r[index.taxon_code] === "TL-042"), "seed 24 TL-042 row");
        return `rawRows=${rows.length}=sum(obs); drafts + legacy preserved`;
      }
    }
  ]
};
