import { assert, assertEqual, assertStatus, assertApiError } from "../lib/harness.mjs";
import { createDraft, validDraft, addObservation, submitSurvey, createSubmitted, getSurvey } from "../lib/factories.mjs";

async function expectEffortError(ctx, body, requiredFields, label) {
  const res = await ctx.http.post("/api/surveys", validDraft(body));
  assertApiError(res, 422, "EFFORT_INVALID", label, requiredFields);
  return res;
}

export default {
  id: "effort",
  title: "变更 01 · 观测强度",
  tests: [
    {
      id: "effort-draft-may-omit", name: "草稿可暂缺强度，提交时被拒", kind: "business",
      expected: "只给站点/日期的草稿 201 且 effortStatus=incomplete；提交返回 422 EFFORT_INVALID 且含 protocol、durationMinutes",
      async run(ctx) {
        const withoutEffort = await ctx.http.post("/api/surveys", { stationCode: "S02", surveyDate: "2026-06-02" });
        assertStatus(withoutEffort, 201, "POST draft with no effort keys");
        const id = withoutEffort.json.survey.id;
        assertEqual(withoutEffort.json.survey.effortStatus, "incomplete", "effortStatus when keys omitted");
        await addObservation(ctx.http, id, { taxonCode: "TL-001", individuals: 1 });
        const res = await submitSurvey(ctx.http, id, 422);
        assertApiError(res, 422, "EFFORT_INVALID", "submit without effort", ["protocol", "durationMinutes"]);
        const detail = await getSurvey(ctx.http, id);
        assertEqual(detail.survey.status, "draft", "survey stays draft after failed submit");
        return `id=${id}, draft incomplete, submit 422 EFFORT_INVALID`;
      }
    },
    {
      id: "effort-draft-rejects-invalid", name: "草稿拒绝非法强度值", kind: "business",
      expected: "非枚举 protocol、0/1441/小数/字符串用时、静止+路程、样线+0/100001/小数路程均 422 EFFORT_INVALID 并指出字段",
      async run(ctx) {
        await expectEffortError(ctx, { protocol: "casual" }, ["protocol"], "bad protocol");
        await expectEffortError(ctx, { durationMinutes: 0 }, ["durationMinutes"], "duration 0");
        await expectEffortError(ctx, { durationMinutes: 1441 }, ["durationMinutes"], "duration 1441");
        await expectEffortError(ctx, { durationMinutes: 1.5 }, ["durationMinutes"], "duration fraction");
        await expectEffortError(ctx, { durationMinutes: "60" }, ["durationMinutes"], "duration string");
        await expectEffortError(ctx, { protocol: "stationary", distanceMeters: 10 }, ["distanceMeters"], "stationary with distance");
        await expectEffortError(ctx, { protocol: "traveling", distanceMeters: 0 }, ["distanceMeters"], "traveling distance 0");
        await expectEffortError(ctx, { protocol: "traveling", distanceMeters: 100001 }, ["distanceMeters"], "traveling distance 100001");
        await expectEffortError(ctx, { protocol: "traveling", distanceMeters: 1.5 }, ["distanceMeters"], "traveling distance fraction");
        await expectEffortError(ctx, { protocol: null, durationMinutes: 60, distanceMeters: 100 }, ["distanceMeters"], "distance without protocol");
        await expectEffortError(ctx, { protocol: 7 }, ["protocol"], "protocol non-string");
        return "10 invalid effort payloads rejected";
      }
    },
    {
      id: "effort-draft-accepts-boundaries", name: "边界值可保存", kind: "business",
      expected: "stationary 1/1440 分钟、traveling 1/1 与 1440/100000 可建草稿；traveling 缺路程草稿 incomplete",
      async run(ctx) {
        const a = await createDraft(ctx.http, { protocol: "stationary", durationMinutes: 1, distanceMeters: null });
        assertEqual(a.effortStatus, "valid", "stationary 1");
        const b = await createDraft(ctx.http, { protocol: "stationary", durationMinutes: 1440, distanceMeters: null });
        assertEqual(b.effortStatus, "valid", "stationary 1440");
        const c = await createDraft(ctx.http, { protocol: "traveling", durationMinutes: 1, distanceMeters: 1 });
        assertEqual(c.effortStatus, "valid", "traveling 1/1");
        const d = await createDraft(ctx.http, { protocol: "traveling", durationMinutes: 1440, distanceMeters: 100000 });
        assertEqual(d.effortStatus, "valid", "traveling 1440/100000");
        const e = await createDraft(ctx.http, { protocol: "traveling", durationMinutes: 60, distanceMeters: null });
        assertEqual(e.effortStatus, "incomplete", "traveling draft without distance");
        return "boundaries accepted, traveling-without-distance draft incomplete";
      }
    },
    {
      id: "effort-patch-rules", name: "PATCH 合并校验", kind: "business",
      expected: "PATCH 后整体校验：转 stationary 未清路程 422；清空后 200；路程/用时越界 422；traveling 缺路程草稿允许",
      async run(ctx) {
        const survey = await createDraft(ctx.http, { protocol: "stationary", durationMinutes: 60, distanceMeters: null });
        const id = survey.id;
        let res = await ctx.http.patch(`/api/surveys/${id}`, { protocol: "stationary", distanceMeters: 100 });
        assertApiError(res, 422, "EFFORT_INVALID", "PATCH stationary+distance", ["distanceMeters"]);
        res = await ctx.http.patch(`/api/surveys/${id}`, { durationMinutes: 1441 });
        assertApiError(res, 422, "EFFORT_INVALID", "PATCH duration 1441", ["durationMinutes"]);
        res = await ctx.http.patch(`/api/surveys/${id}`, { durationMinutes: 0 });
        assertApiError(res, 422, "EFFORT_INVALID", "PATCH duration 0", ["durationMinutes"]);
        res = await ctx.http.patch(`/api/surveys/${id}`, { protocol: "traveling" });
        assertStatus(res, 200, "PATCH to traveling without distance on draft");
        assertEqual(res.json.survey.effortStatus, "incomplete", "traveling draft missing distance status");
        res = await ctx.http.patch(`/api/surveys/${id}`, { distanceMeters: 0 });
        assertApiError(res, 422, "EFFORT_INVALID", "PATCH distance 0", ["distanceMeters"]);
        res = await ctx.http.patch(`/api/surveys/${id}`, { distanceMeters: 100001 });
        assertApiError(res, 422, "EFFORT_INVALID", "PATCH distance 100001", ["distanceMeters"]);
        res = await ctx.http.patch(`/api/surveys/${id}`, { distanceMeters: 2500 });
        assertStatus(res, 200, "PATCH valid distance");
        assertEqual(res.json.survey.effortStatus, "valid", "valid after distance");
        res = await ctx.http.patch(`/api/surveys/${id}`, { protocol: "stationary" });
        assertApiError(res, 422, "EFFORT_INVALID", "PATCH to stationary while distance still set", ["distanceMeters"]);
        res = await ctx.http.patch(`/api/surveys/${id}`, { protocol: "stationary", distanceMeters: null });
        assertStatus(res, 200, "PATCH stationary+clear distance");
        assertEqual(res.json.survey.distanceMeters, null, "distance cleared");
        res = await ctx.http.patch(`/api/surveys/${id}`, { durationMinutes: 100 });
        assertStatus(res, 200, "PATCH duration 100");
        assertEqual(res.json.survey.durationMinutes, 100, "duration 100 persisted");
        return `id=${id}, patch merge rules ok`;
      }
    },
    {
      id: "effort-submit-requirements", name: "提交完整性", kind: "business",
      expected: "缺 protocol / durationMinutes / traveling 的路程分别 422 并指出字段；补全后提交 200；submittedAt 非空",
      async run(ctx) {
        const traveling = await createDraft(ctx.http, { protocol: "traveling", durationMinutes: 60, distanceMeters: null, surveyDate: "2026-06-03" });
        await addObservation(ctx.http, traveling.id, { taxonCode: "TL-001", individuals: 2 });
        let res = await submitSurvey(ctx.http, traveling.id, 422);
        assertApiError(res, 422, "EFFORT_INVALID", "traveling submit without distance", ["distanceMeters"]);
        let detail = await getSurvey(ctx.http, traveling.id);
        assertEqual(detail.survey.status, "draft", "stays draft after missing distance");
        const patch = await ctx.http.patch(`/api/surveys/${traveling.id}`, { distanceMeters: 100 });
        assertStatus(patch, 200, "PATCH distance before submit");
        const submitted = await submitSurvey(ctx.http, traveling.id);
        assertEqual(submitted.status, "submitted", "submit after distance");
        detail = await getSurvey(ctx.http, traveling.id);
        assert(detail.survey.submittedAt && detail.survey.submittedAt.length > 0, "submittedAt set");
        assertEqual(detail.survey.effortStatus, "valid", "submitted effortStatus");

        const missingDuration = await ctx.http.post("/api/surveys", { stationCode: "S03", surveyDate: "2026-06-04", protocol: "stationary" });
        assertStatus(missingDuration, 201, "draft with protocol but no duration");
        await addObservation(ctx.http, missingDuration.json.survey.id, { taxonCode: "TL-002", individuals: 1 });
        res = await submitSurvey(ctx.http, missingDuration.json.survey.id, 422);
        assertApiError(res, 422, "EFFORT_INVALID", "submit without duration", ["durationMinutes"]);
        const patchDuration = await ctx.http.patch(`/api/surveys/${missingDuration.json.survey.id}`, { durationMinutes: 45 });
        assertStatus(patchDuration, 200, "PATCH duration");
        await submitSurvey(ctx.http, missingDuration.json.survey.id);

        const noEffort = await ctx.http.post("/api/surveys", { stationCode: "S04", surveyDate: "2026-06-05" });
        assertStatus(noEffort, 201, "draft without effort");
        await addObservation(ctx.http, noEffort.json.survey.id, { taxonCode: "TL-003", individuals: 1 });
        res = await submitSurvey(ctx.http, noEffort.json.survey.id, 422);
        assertApiError(res, 422, "EFFORT_INVALID", "submit without protocol and duration", ["protocol", "durationMinutes"]);
        return "missing protocol/duration/distance each rejected; completed submit 200";
      }
    },
    {
      id: "effort-submitted-locked", name: "已提交清单锁定", kind: "business",
      expected: "PATCH、加观察、删观察、再次提交均 409 SURVEY_LOCKED",
      async run(ctx) {
        const survey = await createSubmitted(ctx.http, { survey: { stationCode: "S01", surveyDate: "2026-06-20", protocol: "stationary", durationMinutes: 60, distanceMeters: null }, observations: [{ taxonCode: "TL-001", individuals: 2 }] });
        const detail = await getSurvey(ctx.http, survey.id);
        const obsId = detail.observations[0].id;
        let res = await ctx.http.patch(`/api/surveys/${survey.id}`, { notes: "不应成功" });
        assertApiError(res, 409, "SURVEY_LOCKED", "PATCH submitted");
        res = await ctx.http.post(`/api/surveys/${survey.id}/observations`, { taxonCode: "TL-002", individuals: 1 });
        assertApiError(res, 409, "SURVEY_LOCKED", "add observation on submitted");
        res = await ctx.http.del(`/api/surveys/${survey.id}/observations/${obsId}`);
        assertApiError(res, 409, "SURVEY_LOCKED", "delete observation on submitted");
        res = await ctx.http.post(`/api/surveys/${survey.id}/submit`);
        assertApiError(res, 409, "SURVEY_LOCKED", "re-submit");
        return `id=${survey.id}, locked`;
      }
    },
    {
      id: "effort-legacy-preserved", name: "旧值保留", kind: "business",
      expected: "种子 5 的 120/3100、8 的 2000/0 原值不变并标记 legacy-incomplete；24 保持有效",
      async run(ctx) {
        const s5 = await getSurvey(ctx.http, 5);
        assertEqual(s5.survey.protocol, "stationary", "survey 5 protocol preserved");
        assertEqual(s5.survey.durationMinutes, 120, "survey 5 duration preserved");
        assertEqual(s5.survey.distanceMeters, 3100, "survey 5 distance preserved");
        assertEqual(s5.survey.effortStatus, "legacy-incomplete", "survey 5 effortStatus");
        const s8 = await getSurvey(ctx.http, 8);
        assertEqual(s8.survey.protocol, "traveling", "survey 8 protocol preserved");
        assertEqual(s8.survey.durationMinutes, 2000, "survey 8 duration preserved");
        assertEqual(s8.survey.distanceMeters, 0, "survey 8 distance preserved");
        assertEqual(s8.survey.effortStatus, "legacy-incomplete", "survey 8 effortStatus");
        const s7 = await getSurvey(ctx.http, 7);
        assertEqual(s7.survey.durationMinutes, null, "survey 7 duration stays null");
        assertEqual(s7.survey.effortStatus, "legacy-incomplete", "survey 7 effortStatus");
        const s24 = await getSurvey(ctx.http, 24);
        assertEqual(s24.survey.effortStatus, "valid", "survey 24 effortStatus");
        return "legacy values preserved; legacy-incomplete flags correct";
      }
    },
    {
      id: "effort-basic-validation", name: "基础字段校验与错误结构", kind: "business",
      expected: "不存在的日期/站点、超长备注、非法个体数返回 422 VALIDATION_ERROR 及字段；error 结构含 code/message/fields",
      async run(ctx) {
        let res = await ctx.http.post("/api/surveys", validDraft({ surveyDate: "2026-02-30" }));
        assertApiError(res, 422, "VALIDATION_ERROR", "invalid date", ["surveyDate"]);
        res = await ctx.http.post("/api/surveys", validDraft({ stationCode: "S99" }));
        assertApiError(res, 422, "VALIDATION_ERROR", "unknown station", ["stationCode"]);
        res = await ctx.http.post("/api/surveys", validDraft({ notes: "x".repeat(2001) }));
        assertApiError(res, 422, "VALIDATION_ERROR", "notes too long", ["notes"]);
        const survey = await createDraft(ctx.http, { surveyDate: "2026-06-06" });
        res = await ctx.http.patch(`/api/surveys/${survey.id}`, { surveyDate: "2026-13-01" });
        assertApiError(res, 422, "VALIDATION_ERROR", "invalid patch date", ["surveyDate"]);
        res = await ctx.http.post(`/api/surveys/${survey.id}/observations`, { taxonCode: "TL-001", individuals: 0 });
        assertApiError(res, 422, "VALIDATION_ERROR", "individuals 0", ["individuals"]);
        res = await ctx.http.post(`/api/surveys/${survey.id}/observations`, { taxonCode: "TL-001", individuals: 10001 });
        assertApiError(res, 422, "VALIDATION_ERROR", "individuals 10001", ["individuals"]);
        return "basic validation + error envelope ok";
      }
    }
  ]
};