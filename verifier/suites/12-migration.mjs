import { assert, assertEqual, assertDeepEqual, assertStatus, assertApiError, parseCsv } from "../lib/harness.mjs";
import { oracleAnnual, pickAnnual, RAW_HEADER } from "../lib/oracle.mjs";
import { createDraft, addObservation, submitSurvey, getSurvey } from "../lib/factories.mjs";

export default {
  id: "migration",
  title: "旧版数据库就地迁移",
  tests: [
    {
      id: "migration-v1-data-preserved", name: "v1 数据迁移后完整保留", kind: "business",
      expected: "用 initial 的 db:reset 生成 v1 库，再执行候选的 db:migrate：24 清单/96 观察保留；5/7/8 标记 legacy-incomplete；24 仍为已提交含 TL-042；分类 12 个含子种",
      async run(ctx) {
        await ctx.switchToMigratedV1Data();
        const list = await ctx.http.get("/api/surveys");
        assertStatus(list, 200, "GET surveys after migration");
        const surveys = list.json.surveys;
        assertEqual(surveys.length, 24, "survey count after migration");
        assertEqual(surveys.filter((s) => s.status === "submitted").length, 20, "submitted count after migration");
        assertEqual(surveys.filter((s) => s.status === "draft").length, 4, "draft count after migration");
        const s5 = await getSurvey(ctx.http, 5);
        assertEqual(s5.survey.effortStatus, "legacy-incomplete", "migrated survey 5 effortStatus");
        const s8 = await getSurvey(ctx.http, 8);
        assertEqual(s8.survey.durationMinutes, 2000, "migrated survey 8 duration preserved");
        assertEqual(s8.survey.distanceMeters, 0, "migrated survey 8 distance preserved");
        assertEqual(s8.survey.effortStatus, "legacy-incomplete", "migrated survey 8 effortStatus");
        const s24 = await getSurvey(ctx.http, 24);
        assertEqual(s24.survey.status, "submitted", "migrated survey 24 status");
        assert(s24.observations.some((o) => o.taxonCode === "TL-042"), "migrated survey 24 keeps TL-042");
        const taxa = await ctx.http.get("/api/taxa");
        assertStatus(taxa, 200, "GET taxa after migration");
        assertEqual(taxa.json.taxa.length, 12, "taxa count after migration");
        const codes = taxa.json.taxa.map((t) => t.code);
        assert(codes.includes("TL-042A") && codes.includes("TL-042B"), "migration adds split children");
        const post = await ctx.http.get("/api/taxa?date=2026-11-01");
        assertStatus(post, 200, "effective taxa after migration");
        assert(!post.json.taxa.some((t) => t.code === "TL-042"), "retired parent not selectable after split");
        return "v1 DB migrated: surveys=24 (20 submitted + 4 draft), taxa=12";
      }
    },
    {
      id: "migration-raw-and-annual", name: "迁移后 raw.csv 与年报口径", kind: "business",
      expected: "raw.csv 表头 14 列、96 条数据行；2025/2026 年报与 raw.csv oracle 一致；2026 复合记录>0",
      async run(ctx) {
        const raw = await ctx.http.get("/api/export/raw.csv");
        assertStatus(raw, 200, "raw.csv after migration");
        const { header, rows } = parseCsv(raw.text);
        assertDeepEqual(header, RAW_HEADER, "raw.csv header after migration");
        assertEqual(rows.length, 96, "raw.csv data rows after migration");
        for (const year of [2025, 2026]) {
          const res = await ctx.http.get(`/api/annual?year=${year}`);
          assertStatus(res, 200, `annual ${year} after migration`);
          const expected = await oracleAnnual(ctx.http, year);
          assertDeepEqual(pickAnnual(res.json), expected, `annual ${year} oracle after migration`);
        }
        const annual2026 = await ctx.http.get("/api/annual?year=2026");
        assert(annual2026.json.overall.compositeRecords > 0, "legacy TL-042 observations should appear as composite records");
        return `raw rows=96, annual 2025/2026 match oracle, composite2026=${annual2026.json.overall.compositeRecords}`;
      }
    },
    {
      id: "migration-new-rules-active", name: "迁移后新规则生效", kind: "business",
      expected: "迁移库上新建 2026-11-01 清单：缺强度提交 422；加 TL-042 422 TAXON_RETIRED；TL-042A+非法繁殖码 422 BAD_BREEDING_CODE；补全后可提交",
      async run(ctx) {
        const res = await ctx.http.post("/api/surveys", { stationCode: "S01", surveyDate: "2026-11-01", notes: "迁移后新单" });
        assertStatus(res, 201, "POST draft without effort after migration");
        const id = res.json.survey.id;
        let submit = await ctx.http.post(`/api/surveys/${id}/submit`);
        assertApiError(submit, 422, "EFFORT_INVALID", "submit missing effort after migration", ["protocol", "durationMinutes"]);
        let obs = await addObservation(ctx.http, id, { taxonCode: "TL-042", individuals: 1 }, 422);
        assertApiError(obs, 422, "TAXON_RETIRED", "parent code after migration", ["taxonCode"]);
        obs = await addObservation(ctx.http, id, { taxonCode: "TL-042A", individuals: 1, breedingCode: "C9" }, 422);
        assertApiError(obs, 422, "BAD_BREEDING_CODE", "bad breeding after migration", ["breedingCode"]);
        await addObservation(ctx.http, id, { taxonCode: "TL-042A", individuals: 2, breedingCode: "C1" });
        await addObservation(ctx.http, id, { taxonCode: "TL-042B", individuals: 1, breedingCode: "P2" });
        const patch = await ctx.http.patch(`/api/surveys/${id}`, { protocol: "stationary", durationMinutes: 75, distanceMeters: null });
        assertStatus(patch, 200, "PATCH effort after migration");
        await submitSurvey(ctx.http, id);
        return `new survey=${id} submitted with new rules active`;
      }
    }
  ]
};