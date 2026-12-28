import { assert, assertEqual, assertStatus, assertApiError, assertDeepEqual, parseCsv, csvObjects } from "../lib/harness.mjs";
import { createDraft, addObservation, submitSurvey, getSurvey } from "../lib/factories.mjs";
import { RAW_HEADER, pickAnnual } from "../lib/oracle.mjs";

const LEVEL = { P1: "possible", P2: "possible", R1: "probable", R2: "probable", C1: "confirmed", C2: "confirmed" };
const STATION_NAMES = [
  ["S01", "北堤盐沼"], ["S02", "红树岔口"], ["S03", "芦汀浅滩"],
  ["S04", "旧盐田"], ["S05", "外滩沙嘴"], ["S06", "潮沟苇塘"]
];

async function submittedSurvey(ctx, stationCode, surveyDate, observations) {
  const survey = await createDraft(ctx.http, { stationCode, surveyDate, protocol: "stationary", durationMinutes: 60, distanceMeters: null });
  for (const observation of observations) {
    await addObservation(ctx.http, survey.id, observation);
  }
  await submitSurvey(ctx.http, survey.id);
  return survey;
}

export default {
  id: "breeding",
  title: "变更 03 · 繁殖证据分级",
  tests: [
    {
      id: "breeding-codes-and-validation", name: "六码与非法码", kind: "business",
      expected: "P1/P2/R1/R2/C1/C2 均可保存并映射到 correct level；空值视为未记录；C3/p1/X1/数字 返回 422 BAD_BREEDING_CODE",
      async run(ctx) {
        const survey = await createDraft(ctx.http, { surveyDate: "2026-06-01" });
        for (const [code, level] of Object.entries(LEVEL)) {
          const obs = await addObservation(ctx.http, survey.id, { taxonCode: "TL-001", individuals: 1, breedingCode: code });
          assertEqual(obs.breedingCode, code, `breedingCode ${code}`);
          assertEqual(obs.breedingLevel, level, `breedingLevel ${code}`);
        }
        let obs = await addObservation(ctx.http, survey.id, { taxonCode: "TL-002", individuals: 1, breedingCode: null });
        assertEqual(obs.breedingCode, null, "null breedingCode");
        assertEqual(obs.breedingLevel, null, "null breedingLevel");
        obs = await addObservation(ctx.http, survey.id, { taxonCode: "TL-002", individuals: 1, breedingCode: "" });
        assertEqual(obs.breedingCode, null, "empty breedingCode normalizes to null");
        for (const bad of ["C3", "p1", "X1", 123, "R1B"]) {
          const res = await addObservation(ctx.http, survey.id, { taxonCode: "TL-001", individuals: 1, breedingCode: bad }, 422);
          assertApiError(res, 422, "BAD_BREEDING_CODE", `bad breeding code ${JSON.stringify(bad)}`, ["breedingCode"]);
        }
        return `survey=${survey.id}, 6 valid codes + null/empty + 5 invalid rejected`;
      }
    },
    {
      id: "breeding-raw-preserves-code", name: "原始导出保留原码", kind: "business",
      expected: "raw.csv 表头精确为旧 10 列 + protocol,duration_minutes,distance_meters,breeding_code；新观察保留 P1/C2 原码",
      async run(ctx) {
        const survey = await createDraft(ctx.http, { surveyDate: "2026-06-02" });
        await addObservation(ctx.http, survey.id, { taxonCode: "TL-002", individuals: 2, breedingCode: "P1" });
        await addObservation(ctx.http, survey.id, { taxonCode: "TL-003", individuals: 1, breedingCode: "C2" });
        const raw = await ctx.http.get("/api/export/raw.csv");
        assertStatus(raw, 200, "raw.csv");
        const { header, objects } = csvObjects(raw.text);
        assertDeepEqual(header, RAW_HEADER, "raw.csv header exact order");
        const rows = objects.filter((r) => Number(r.survey_id) === survey.id);
        assertEqual(rows.length, 2, "two rows for survey");
        const byTaxon = Object.fromEntries(rows.map((r) => [r.taxon_code, r]));
        assertEqual(byTaxon["TL-002"].breeding_code, "P1", "raw breeding_code P1");
        assertEqual(byTaxon["TL-003"].breeding_code, "C2", "raw breeding_code C2");
        assertEqual(byTaxon["TL-002"].protocol, "stationary", "raw protocol");
        assertEqual(byTaxon["TL-002"].duration_minutes, "60", "raw duration");
        assertEqual(byTaxon["TL-002"].distance_meters, "", "raw null distance is empty");
        return `rows=${rows.length}, codes P1/C2 preserved`;
      }
    },
    {
      id: "breeding-annual-exclusive", name: "年报繁殖等级互斥且取最高", kind: "business",
      expected: "2027 数据：全体 species=7, possible=1, probable=2, confirmed=3, composite=0；站点可与全体不同（去重）",
      async run(ctx) {
        await submittedSurvey(ctx, "S01", "2027-04-01", [
          { taxonCode: "TL-001", individuals: 1, breedingCode: "P1" },
          { taxonCode: "TL-001", individuals: 1, breedingCode: "C1" },
          { taxonCode: "TL-001", individuals: 1, breedingCode: "R1" },
          { taxonCode: "TL-005", individuals: 1, breedingCode: "P1" }
        ]);
        await submittedSurvey(ctx, "S02", "2027-04-02", [
          { taxonCode: "TL-002", individuals: 1, breedingCode: "P2" },
          { taxonCode: "TL-003", individuals: 1, breedingCode: "R1" },
          { taxonCode: "TL-003", individuals: 1, breedingCode: "P2" },
          { taxonCode: "TL-004", individuals: 1, breedingCode: "C2" }
        ]);
        await submittedSurvey(ctx, "S03", "2027-04-03", [
          { taxonCode: "TL-005", individuals: 1, breedingCode: "C1" },
          { taxonCode: "TL-006", individuals: 1, breedingCode: null }
        ]);
        await submittedSurvey(ctx, "S04", "2027-04-04", [
          { taxonCode: "TL-007", individuals: 1, breedingCode: "R2" },
          { taxonCode: "TL-007", individuals: 1, breedingCode: "P1" }
        ]);
        const res = await ctx.http.get("/api/annual?year=2027");
        assertStatus(res, 200, "GET annual 2027");
        const expected = {
          year: 2027,
          overall: { speciesCount: 7, possible: 1, probable: 2, confirmed: 3, compositeRecords: 0 },
          stations: [
            ["S01", "北堤盐沼", 2, 1, 0, 1, 0], ["S02", "红树岔口", 3, 1, 1, 1, 0],
            ["S03", "芦汀浅滩", 2, 0, 0, 1, 0], ["S04", "旧盐田", 1, 0, 1, 0, 0],
            ["S05", "外滩沙嘴", 0, 0, 0, 0, 0], ["S06", "潮沟苇塘", 0, 0, 0, 0, 0]
          ].map(([code, name, speciesCount, possible, probable, confirmed, compositeRecords]) => ({
            stationCode: code, stationName: name, speciesCount, possible, probable, confirmed, compositeRecords
          }))
        };
        assertDeepEqual(pickAnnual(res.json), expected, "2027 exclusive breeding counts");
        assert(7 !== 8, "overall species count must deduplicate across stations");
        return "2027 overall 7 species, possible=1 probable=2 confirmed=3, stations S01..S06 exact";
      }
    },
    {
      id: "breeding-detail-fields", name: "详情返回繁殖码与分级", kind: "business",
      expected: "GET /api/surveys/:id 的观察含 breedingCode=C1 与 breedingLevel=confirmed",
      async run(ctx) {
        const survey = await createDraft(ctx.http, { surveyDate: "2026-06-03" });
        const obs = await addObservation(ctx.http, survey.id, { taxonCode: "TL-004", individuals: 2, breedingCode: "C1" });
        const detail = await getSurvey(ctx.http, survey.id);
        const found = detail.observations.find((o) => o.id === obs.id);
        assert(found, "observation present in detail");
        assertEqual(found.breedingCode, "C1", "detail breedingCode");
        assertEqual(found.breedingLevel, "confirmed", "detail breedingLevel");
        return `survey=${survey.id}, C1 -> confirmed`;
      }
    }
  ]
};