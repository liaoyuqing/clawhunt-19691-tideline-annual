import { assert, assertEqual, assertStatus, assertApiError, assertDeepEqual } from "../lib/harness.mjs";
import { createDraft, addObservation, submitSurvey, getSurvey } from "../lib/factories.mjs";

const PRE = "2026-10-31";
const POST = "2026-11-01";
const BASE_CODES = ["TL-001", "TL-002", "TL-003", "TL-004", "TL-005", "TL-006", "TL-007", "TL-008", "TL-009"];

export default {
  id: "taxon",
  title: "变更 02 · 分类修订与生效日",
  tests: [
    {
      id: "taxon-selectable-by-date", name: "按巡护日期返回可用物种", kind: "business",
      expected: "2026-10-31 可选 TL-001..TL-009 + TL-042 共 10 个；2026-11-01 可选 TL-001..TL-009 + TL-042A/B 共 11 个；非法日期 422",
      async run(ctx) {
        const pre = await ctx.http.get(`/api/taxa?date=${PRE}`);
        assertStatus(pre, 200, "taxa pre-split");
        const preCodes = pre.json.taxa.map((t) => t.code);
        assertDeepEqual(preCodes, [...BASE_CODES, "TL-042"], "pre-split effective taxa");
        assert(pre.json.taxa.every((t) => t.isEffective === true), "pre-split isEffective flags");
        const post = await ctx.http.get(`/api/taxa?date=${POST}`);
        assertStatus(post, 200, "taxa post-split");
        const postCodes = post.json.taxa.map((t) => t.code);
        assertDeepEqual(postCodes, [...BASE_CODES, "TL-042A", "TL-042B"], "post-split effective taxa");
        const bad = await ctx.http.get("/api/taxa?date=2026-13-40");
        assertApiError(bad, 422, "VALIDATION_ERROR", "bad date filter", ["surveyDate"]);
        return `pre=${preCodes.length}, post=${postCodes.length}`;
      }
    },
    {
      id: "taxon-pre-split-rejects-children", name: "生效日前只许父码", kind: "business",
      expected: "2026-10-31 草稿加 TL-042A/B 返回 422 TAXON_NOT_EFFECTIVE；不存在码 TAXON_UNKNOWN；TL-042 与 TL-001 成功",
      async run(ctx) {
        const survey = await createDraft(ctx.http, { surveyDate: PRE });
        for (const code of ["TL-042A", "TL-042B"]) {
          const res = await addObservation(ctx.http, survey.id, { taxonCode: code, individuals: 1 }, 422);
          assertApiError(res, 422, "TAXON_NOT_EFFECTIVE", `pre-split ${code}`, ["taxonCode"]);
        }
        const unknown = await addObservation(ctx.http, survey.id, { taxonCode: "TL-999", individuals: 1 }, 422);
        assertApiError(unknown, 422, "TAXON_UNKNOWN", "unknown taxon", ["taxonCode"]);
        const parent = await addObservation(ctx.http, survey.id, { taxonCode: "TL-042", individuals: 1 });
        assertEqual(parent.taxonCode, "TL-042", "parent code accepted before effective date");
        const leaf = await addObservation(ctx.http, survey.id, { taxonCode: "TL-001", individuals: 1 });
        assertEqual(leaf.taxonCode, "TL-001", "base leaf accepted");
        return `id=${survey.id}, children rejected before effective date`;
      }
    },
    {
      id: "taxon-post-split-rejects-parent", name: "生效日起只许子码", kind: "business",
      expected: "2026-11-01 草稿加 TL-042 返回 422 TAXON_RETIRED；TL-042A/B 与 TL-001 成功",
      async run(ctx) {
        const survey = await createDraft(ctx.http, { surveyDate: POST });
        let res = await addObservation(ctx.http, survey.id, { taxonCode: "TL-042", individuals: 1 }, 422);
        assertApiError(res, 422, "TAXON_RETIRED", "post-split parent", ["taxonCode"]);
        for (const code of ["TL-042A", "TL-042B", "TL-001"]) {
          const obs = await addObservation(ctx.http, survey.id, { taxonCode: code, individuals: 1 });
          assertEqual(obs.taxonCode, code, `${code} accepted on/after effective date`);
        }
        return `id=${survey.id}, parent rejected on effective date`;
      }
    },
    {
      id: "taxon-boundary-submit", name: "生效日前一天父码可提交", kind: "business",
      expected: "2026-10-31 含 TL-042 观察且强度有效的清单可提交，观察不被改写",
      async run(ctx) {
        const survey = await createDraft(ctx.http, { surveyDate: PRE });
        await addObservation(ctx.http, survey.id, { taxonCode: "TL-042", individuals: 2 });
        const submitted = await submitSurvey(ctx.http, survey.id);
        assertEqual(submitted.status, "submitted", "submit on 2026-10-31");
        const detail = await getSurvey(ctx.http, survey.id);
        assertEqual(detail.observations[0].taxonCode, "TL-042", "observation remains TL-042");
        const raw = await ctx.http.get("/api/export/raw.csv");
        const { parseCsv } = await import("../lib/harness.mjs");
        const { header, rows } = parseCsv(raw.text);
        const index = Object.fromEntries(header.map((name, i) => [name, i]));
        assert(rows.some((r) => Number(r[index.survey_id]) === survey.id && r[index.taxon_code] === "TL-042"), "raw row should keep TL-042");
        return `id=${survey.id}, submitted with historical parent code`;
      }
    },
    {
      id: "taxon-reschedule-revalidation", name: "改期后提交整体重验", kind: "business",
      expected: "跨期改期不自动改写观察；提交按新日期重验并返回 422；改回后提交成功",
      async run(ctx) {
        const a = await createDraft(ctx.http, { surveyDate: PRE });
        await addObservation(ctx.http, a.id, { taxonCode: "TL-042", individuals: 1 });
        let res = await ctx.http.patch(`/api/surveys/${a.id}`, { surveyDate: "2026-11-05" });
        assertStatus(res, 200, "reschedule draft A into post-split period");
        let detail = await getSurvey(ctx.http, a.id);
        assertEqual(detail.survey.surveyDate, "2026-11-05", "date changed");
        assertEqual(detail.observations[0].taxonCode, "TL-042", "observation not auto-rewritten");
        res = await submitSurvey(ctx.http, a.id, 422);
        assertApiError(res, 422, "TAXON_RETIRED", "submit A after reschedule", ["observations"]);
        detail = await getSurvey(ctx.http, a.id);
        assertEqual(detail.survey.status, "draft", "A remains draft");
        res = await ctx.http.patch(`/api/surveys/${a.id}`, { surveyDate: PRE });
        assertStatus(res, 200, "reschedule A back");
        await submitSurvey(ctx.http, a.id);

        const b = await createDraft(ctx.http, { surveyDate: "2026-11-05" });
        await addObservation(ctx.http, b.id, { taxonCode: "TL-042A", individuals: 1 });
        res = await ctx.http.patch(`/api/surveys/${b.id}`, { surveyDate: "2026-10-30" });
        assertStatus(res, 200, "reschedule draft B before effective date");
        detail = await getSurvey(ctx.http, b.id);
        assertEqual(detail.observations[0].taxonCode, "TL-042A", "B observation not auto-rewritten");
        res = await submitSurvey(ctx.http, b.id, 422);
        assertApiError(res, 422, "TAXON_NOT_EFFECTIVE", "submit B before effective date", ["observations"]);
        res = await ctx.http.patch(`/api/surveys/${b.id}`, { surveyDate: POST });
        assertStatus(res, 200, "reschedule B to effective date");
        await submitSurvey(ctx.http, b.id);
        return `A=${a.id}, B=${b.id}, revalidation ok`;
      }
    },
    {
      id: "taxon-seed-cross-period-draft", name: "种子跨期草稿重验", kind: "business",
      expected: "种子 28（2026-10-30 草稿含 TL-042A）提交 422 TAXON_NOT_EFFECTIVE；改期到 2026-11-01 后提交 200",
      async run(ctx) {
        let detail = await getSurvey(ctx.http, 28);
        assertEqual(detail.survey.status, "draft", "seed 28 status before");
        assertEqual(detail.survey.surveyDate, "2026-10-30", "seed 28 date");
        assert(detail.observations.some((o) => o.taxonCode === "TL-042A"), "seed 28 has TL-042A");
        let res = await submitSurvey(ctx.http, 28, 422);
        assertApiError(res, 422, "TAXON_NOT_EFFECTIVE", "seed 28 submit before effective date", ["observations"]);
        detail = await getSurvey(ctx.http, 28);
        assertEqual(detail.survey.status, "draft", "seed 28 stays draft");
        res = await ctx.http.patch("/api/surveys/28", { surveyDate: POST });
        assertStatus(res, 200, "seed 28 reschedule");
        await submitSurvey(ctx.http, 28);
        return "seed 28: 422 then reschedule then 200";
      }
    },
    {
      id: "taxon-history-not-rewritten", name: "历史提交保留旧码", kind: "business",
      expected: "种子 24（2026-11-07 已提交）观察仍为 TL-042；/api/taxa/TL-042 显示复合群及两个子种",
      async run(ctx) {
        const detail = await getSurvey(ctx.http, 24);
        assertEqual(detail.survey.status, "submitted", "seed 24 status");
        assert(detail.observations.some((o) => o.taxonCode === "TL-042"), "seed 24 observation TL-042 preserved");
        const taxon = await ctx.http.get("/api/taxa/TL-042");
        assertStatus(taxon, 200, "GET /api/taxa/TL-042");
        assertEqual(taxon.json.taxon.isLeaf, false, "TL-042 isLeaf");
        assertDeepEqual(taxon.json.children.map((c) => c.code), ["TL-042A", "TL-042B"], "TL-042 children");
        const raw = await ctx.http.get("/api/export/raw.csv");
        const { parseCsv } = await import("../lib/harness.mjs");
        const { header, rows } = parseCsv(raw.text);
        const index = Object.fromEntries(header.map((name, i) => [name, i]));
        assert(rows.some((r) => Number(r[index.survey_id]) === 24 && r[index.taxon_code] === "TL-042"), "raw.csv keeps TL-042 for survey 24");
        return "history preserved; composite detail lists children";
      }
    },
    {
      id: "taxon-unknown-detail-404", name: "未知物种详情 404", kind: "business",
      expected: "GET /api/taxa/TL-999 返回 404",
      async run(ctx) {
        const res = await ctx.http.get("/api/taxa/TL-999");
        assertEqual(res.status, 404, "unknown taxon detail status");
        return "HTTP 404";
      }
    }
  ]
};
