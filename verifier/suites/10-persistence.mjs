import { assert, assertEqual, assertDeepEqual, assertStatus, parseCsv } from "../lib/harness.mjs";
import { oracleAnnual, pickAnnual } from "../lib/oracle.mjs";
import { createDraft, addObservation, submitSurvey, getSurvey } from "../lib/factories.mjs";

export default {
  id: "persistence",
  title: "重启后数据持久化",
  tests: [
    {
      id: "persistence-restart", name: "清单/观察/年报在重启后保持", kind: "business",
      expected: "创建并提交 2029 清单后重启服务：详情、raw.csv 行、2029 年报与 oracle 均保持不变",
      async run(ctx) {
        const survey = await createDraft(ctx.http, { stationCode: "S02", surveyDate: "2029-03-03", protocol: "traveling", durationMinutes: 80, distanceMeters: 1800, notes: "重启持久化" });
        await addObservation(ctx.http, survey.id, { taxonCode: "TL-001", individuals: 4, breedingCode: "P1", note: "重启前" });
        await submitSurvey(ctx.http, survey.id);
        const before = await getSurvey(ctx.http, survey.id);
        const annualBefore = await ctx.http.get("/api/annual?year=2029");
        assertStatus(annualBefore, 200, "annual before restart");
        const expectedBefore = await oracleAnnual(ctx.http, 2029);
        assertDeepEqual(pickAnnual(annualBefore.json), expectedBefore, "annual 2029 before restart");
        const rawBefore = await ctx.http.get("/api/export/raw.csv");
        assertStatus(rawBefore, 200, "raw before restart");

        await ctx.restartServer();

        const after = await getSurvey(ctx.http, survey.id);
        assertEqual(after.survey.status, "submitted", "status after restart");
        assertEqual(after.survey.notes, "重启持久化", "notes after restart");
        assertEqual(after.survey.durationMinutes, 80, "duration after restart");
        assertEqual(after.survey.distanceMeters, 1800, "distance after restart");
        assertEqual(after.observations.length, 1, "observation count after restart");
        assertEqual(after.observations[0].breedingCode, "P1", "breedingCode after restart");
        assertEqual(after.survey.effortStatus, "valid", "effortStatus after restart");
        assertEqual(JSON.stringify({ status: before.survey.status, obs: before.observations.map((o) => o.taxonCode) }), JSON.stringify({ status: after.survey.status, obs: after.observations.map((o) => o.taxonCode) }), "before/after survey snapshot");

        const rawAfter = await ctx.http.get("/api/export/raw.csv");
        assertStatus(rawAfter, 200, "raw after restart");
        const { header, rows } = parseCsv(rawAfter.text);
        const index = Object.fromEntries(header.map((name, i) => [name, i]));
        const row = rows.find((r) => Number(r[index.survey_id]) === survey.id);
        assert(row, "raw row present after restart");
        assertEqual(row[index.status], "submitted", "raw status after restart");
        assertEqual(row[index.breeding_code], "P1", "raw breeding code after restart");

        const annualAfter = await ctx.http.get("/api/annual?year=2029");
        assertStatus(annualAfter, 200, "annual after restart");
        assertEqual(annualAfter.text, annualBefore.text, "annual JSON unchanged across restart");
        const expectedAfter = await oracleAnnual(ctx.http, 2029);
        assertDeepEqual(pickAnnual(annualAfter.json), expectedAfter, "annual 2029 after restart");
        return `surveyId=${survey.id}, annual 2029 unchanged, raw row persists`;
      }
    }
  ]
};
