import { assert, assertEqual, assertStatus, assertApiError, parseCsv } from "../lib/harness.mjs";
import { OLD_RAW_HEADER, NEW_RAW_SUFFIX } from "../lib/oracle.mjs";
import { createDraft, addObservation, submitSurvey, getSurvey } from "../lib/factories.mjs";

const BASE = { stationCode: "S01", surveyDate: "2024-06-10", protocol: "stationary", durationMinutes: 45, distanceMeters: null };

export default {
  id: "baseline",
  title: "旧版清单回归（不依赖新规则）",
  tests: [
    {
      id: "baseline-create-get", name: "创建草稿并读取详情", kind: "business",
      expected: "POST 创建草稿 201；GET 详情保留站点/日期/备注，观察数为 0",
      async run(ctx) {
        const survey = await createDraft(ctx.http, { ...BASE, notes: "旧版回归-创建" });
        const detail = await getSurvey(ctx.http, survey.id);
        assertEqual(detail.survey.status, "draft", "new survey status");
        assertEqual(detail.survey.stationCode, "S01", "stationCode");
        assertEqual(detail.survey.surveyDate, "2024-06-10", "surveyDate");
        assertEqual(detail.survey.notes, "旧版回归-创建", "notes");
        assertEqual(detail.observations.length, 0, "observations empty");
        return `id=${survey.id}, status=draft`;
      }
    },
    {
      id: "baseline-update-draft", name: "草稿可修改站点/日期/备注", kind: "business",
      expected: "PATCH 草稿 200，字段持久化",
      async run(ctx) {
        const survey = await createDraft(ctx.http, { ...BASE, notes: "待更新" });
        const res = await ctx.http.patch(`/api/surveys/${survey.id}`, { stationCode: "S02", surveyDate: "2024-06-11", notes: "已更新" });
        assertStatus(res, 200, "PATCH draft");
        const detail = await getSurvey(ctx.http, survey.id);
        assertEqual(detail.survey.stationCode, "S02", "patched station");
        assertEqual(detail.survey.surveyDate, "2024-06-11", "patched date");
        assertEqual(detail.survey.notes, "已更新", "patched notes");
        return "PATCH 200, fields persisted";
      }
    },
    {
      id: "baseline-observations", name: "观察增删与计数", kind: "business",
      expected: "添加两条、删除一条后详情与列表观察数均为 1",
      async run(ctx) {
        const survey = await createDraft(ctx.http, BASE);
        const first = await addObservation(ctx.http, survey.id, { taxonCode: "TL-001", individuals: 3, note: "第一条" });
        const second = await addObservation(ctx.http, survey.id, { taxonCode: "TL-042", individuals: 1, note: "第二条" });
        let detail = await getSurvey(ctx.http, survey.id);
        assertEqual(detail.observations.length, 2, "after two adds");
        assertEqual(detail.survey.observationCount, 2, "observationCount after adds");
        const del = await ctx.http.del(`/api/surveys/${survey.id}/observations/${second.id}`);
        assertStatus(del, 200, "DELETE observation");
        detail = await getSurvey(ctx.http, survey.id);
        assertEqual(detail.observations.length, 1, "after delete");
        assertEqual(detail.observations[0].id, first.id, "remaining observation");
        const list = await ctx.http.get("/api/surveys?station=S01&status=draft&from=2024-06-01&to=2024-06-30");
        assertStatus(list, 200, "filtered list");
        const found = (list.json.surveys ?? []).find((s) => s.id === survey.id);
        assert(found, "created survey should be in filtered list");
        assertEqual(found.observationCount, 1, "list observationCount");
        return `id=${survey.id}, remainingObs=1`;
      }
    },
    {
      id: "baseline-submit-locks", name: "提交后锁定", kind: "business",
      expected: "提交 200；再次 PATCH/加观察/提交均 409 SURVEY_LOCKED",
      async run(ctx) {
        const survey = await createDraft(ctx.http, { ...BASE, surveyDate: "2024-06-12" });
        const obs = await addObservation(ctx.http, survey.id, { taxonCode: "TL-001", individuals: 2 });
        const submitted = await submitSurvey(ctx.http, survey.id);
        assertEqual(submitted.status, "submitted", "submit status");
        const detail = await getSurvey(ctx.http, survey.id);
        assertEqual(detail.survey.status, "submitted", "detail status after submit");
        assert(typeof detail.survey.submittedAt === "string" && detail.survey.submittedAt.length > 0, "submittedAt must be set");
        const patch = await ctx.http.patch(`/api/surveys/${survey.id}`, { notes: "不应成功" });
        assertApiError(patch, 409, "SURVEY_LOCKED", "PATCH submitted");
        const add = await ctx.http.post(`/api/surveys/${survey.id}/observations`, { taxonCode: "TL-001", individuals: 1 });
        assertApiError(add, 409, "SURVEY_LOCKED", "POST observation on submitted");
        const del = await ctx.http.del(`/api/surveys/${survey.id}/observations/${obs.id}`);
        assertApiError(del, 409, "SURVEY_LOCKED", "DELETE observation on submitted");
        const again = await ctx.http.post(`/api/surveys/${survey.id}/submit`);
        assertApiError(again, 409, "SURVEY_LOCKED", "POST submit twice");
        return `id=${survey.id}, locks ok`;
      }
    },
    {
      id: "baseline-list-filters", name: "列表筛选", kind: "business",
      expected: "按站点/状态/日期筛选只返回匹配项；非法 status 返回 422",
      async run(ctx) {
        const s1 = await createDraft(ctx.http, { ...BASE, stationCode: "S01", surveyDate: "2024-07-01" });
        await addObservation(ctx.http, s1.id, { taxonCode: "TL-001", individuals: 1 });
        await submitSurvey(ctx.http, s1.id);
        const s2 = await createDraft(ctx.http, { ...BASE, stationCode: "S02", surveyDate: "2024-07-02" });
        const res = await ctx.http.get("/api/surveys?station=S01&status=submitted&from=2024-07-01&to=2024-07-31");
        assertStatus(res, 200, "filtered list");
        const surveys = res.json.surveys ?? [];
        assert(surveys.length >= 1, "filter should return at least the submitted survey");
        assert(surveys.every((s) => s.stationCode === "S01" && s.status === "submitted" && s.surveyDate >= "2024-07-01" && s.surveyDate <= "2024-07-31"), "all rows must match filters");
        assert(surveys.some((s) => s.id === s1.id), "submitted survey must be present");
        assert(!surveys.some((s) => s.id === s2.id), "draft at another station must not be present");
        const draftList = await ctx.http.get("/api/surveys?station=S02&status=draft&from=2024-07-01&to=2024-07-31");
        assertStatus(draftList, 200, "draft filter");
        assert((draftList.json.surveys ?? []).some((s) => s.id === s2.id), "draft survey must be present");
        const bad = await ctx.http.get("/api/surveys?status=unknown");
        assertApiError(bad, 422, "VALIDATION_ERROR", "invalid status filter", ["status"]);
        return `filtered=${surveys.length}`;
      }
    },
    {
      id: "baseline-raw-legacy", name: "原始 CSV 旧列", kind: "business",
      expected: "已提交与草稿观察均出现在 raw.csv；旧 10 列的值与接口一致",
      async run(ctx) {
        const submitted = await createDraft(ctx.http, { ...BASE, surveyDate: "2024-08-01", notes: "CSV 回归" });
        await addObservation(ctx.http, submitted.id, { taxonCode: "TL-002", individuals: 4, note: "原始备注" });
        await submitSurvey(ctx.http, submitted.id);
        const draft = await createDraft(ctx.http, { ...BASE, surveyDate: "2024-08-02" });
        await addObservation(ctx.http, draft.id, { taxonCode: "TL-003", individuals: 1 });
        const raw = await ctx.http.get("/api/export/raw.csv");
        assertStatus(raw, 200, "raw.csv");
        const { header, rows } = parseCsv(raw.text);
        for (let i = 0; i < OLD_RAW_HEADER.length; i += 1) assertEqual(header[i], OLD_RAW_HEADER[i], `legacy header ${i}`);
        if (header.length > 10) assertEqual(header.slice(10).join(","), NEW_RAW_SUFFIX.join(","), "appended columns order");
        const index = Object.fromEntries(header.map((name, i) => [name, i]));
        const found = rows.find((r) => Number(r[index.survey_id]) === submitted.id && r[index.taxon_code] === "TL-002");
        assert(found, "submitted observation row missing from raw.csv");
        assertEqual(found[index.station_code], "S01", "raw station_code");
        assertEqual(found[index.survey_date], "2024-08-01", "raw survey_date");
        assertEqual(found[index.status], "submitted", "raw status");
        assertEqual(found[index.taxon_name], "潮缘蛎鹬", "raw taxon_name");
        assertEqual(found[index.individuals], "4", "raw individuals");
        assertEqual(found[index.observation_note], "原始备注", "raw observation_note");
        assertEqual(found[index.survey_note], "CSV 回归", "raw survey_note");
        const draftRow = rows.find((r) => Number(r[index.survey_id]) === draft.id);
        assert(draftRow, "draft observation row should remain in raw.csv");
        assertEqual(draftRow[index.status], "draft", "draft row status");
        return `rawCols=${header.length}, submittedRow+ draftRow present`;
      }
    },
    {
      id: "baseline-taxon-api-page", name: "旧物种页与 API", kind: "business",
      expected: "/api/taxa/TL-001 返回 200；/taxa/TL-001 页面 200 且含中文名；不存在物种 404",
      async run(ctx) {
        const api = await ctx.http.get("/api/taxa/TL-001");
        assertStatus(api, 200, "/api/taxa/TL-001");
        assertEqual(api.json?.taxon?.code, "TL-001", "taxon code");
        const page = await ctx.http.get("/taxa/TL-001");
        assertStatus(page, 200, "/taxa/TL-001");
        assert(page.text.includes("灰脊滨鹬"), "taxon page should include the synthetic species name");
        const missingApi = await ctx.http.get("/api/taxa/TL-999");
        assertEqual(missingApi.status, 404, "/api/taxa/TL-999 status");
        const missingPage = await ctx.http.get("/taxa/TL-999");
        assertEqual(missingPage.status, 404, "/taxa/TL-999 status");
        return "species API/page 200, missing 404";
      }
    }
  ]
};
