import { assert, assertEqual, assertDeepEqual, assertStatus, parseCsv, sleep } from "../lib/harness.mjs";
import { oracleAnnual, pickAnnual, ANNUAL_HEADER, expectedAnnualCsvRows } from "../lib/oracle.mjs";
import { createDraft, addObservation, submitSurvey } from "../lib/factories.mjs";

const SURVEY_COUNT = 80;
const OBS_PER_SURVEY = 4;
const STATIONS = ["S01", "S02", "S03", "S04", "S05", "S06"];
const TAXA = ["TL-001", "TL-002", "TL-003", "TL-004", "TL-005", "TL-006", "TL-007", "TL-008", "TL-009"];
const BREEDING = [null, "P1", "R1", "C1"];

export default {
  id: "performance",
  title: "规模数据下的年报正确性与宽松时延上界",
  tests: [
    {
      id: "performance-scale-annual", name: "2028 年 80 清单 × 4 观察", kind: "business",
      expected: "通过 HTTP 创建 80 个已提交清单（320 条观察）；annual 2028 三次请求均等于 raw.csv 独立重算，最大耗时 < 15000ms（仅宽松上界），annual.csv 同口径",
      async run(ctx) {
        const started = Date.now();
        for (let i = 0; i < SURVEY_COUNT; i += 1) {
          const month = String((i % 12) + 1).padStart(2, "0");
          const day = String((i % 27) + 1).padStart(2, "0");
          const traveling = i % 2 === 1;
          const survey = await createDraft(ctx.http, {
            stationCode: STATIONS[i % STATIONS.length],
            surveyDate: `2028-${month}-${day}`,
            protocol: traveling ? "traveling" : "stationary",
            durationMinutes: 60 + (i % 30),
            distanceMeters: traveling ? 500 + i * 10 : null,
            notes: `规模数据 ${i}`
          });
          for (let j = 0; j < OBS_PER_SURVEY; j += 1) {
            await addObservation(ctx.http, survey.id, {
              taxonCode: TAXA[(i + j) % TAXA.length],
              individuals: 1 + ((i + j) % 5),
              breedingCode: BREEDING[(i + j) % BREEDING.length],
              note: ""
            });
          }
          await submitSurvey(ctx.http, survey.id);
        }
        const createMs = Date.now() - started;
        const expected = await oracleAnnual(ctx.http, 2028);
        const timings = [];
        let last = null;
        for (let i = 0; i < 3; i += 1) {
          const t0 = performance.now();
          const res = await ctx.http.get("/api/annual?year=2028");
          const ms = Math.round(performance.now() - t0);
          assertStatus(res, 200, `annual 2028 run ${i + 1}`);
          assertDeepEqual(pickAnnual(res.json), expected, `annual 2028 oracle run ${i + 1}`);
          timings.push(ms);
          last = res;
        }
        const maxMs = Math.max(...timings);
        assert(maxMs < 15000, `annual 2028 max latency ${maxMs}ms exceeded the generous 15000ms ceiling`);
        assertEqual(expected.overall.speciesCount > 0, true, "scale dataset should yield species");
        assertEqual(expected.stations.reduce((sum, s) => sum + s.compositeRecords, 0), 0, "no composite rows in 2028 scale data");
        const csvRes = await ctx.http.get("/api/annual.csv?year=2028");
        assertStatus(csvRes, 200, "annual.csv 2028");
        const { header, rows } = parseCsv(csvRes.text);
        assertDeepEqual(header, ANNUAL_HEADER, "annual.csv 2028 header");
        assertDeepEqual(rows, expectedAnnualCsvRows(expected), "annual.csv 2028 rows");
        const raw = await ctx.http.get("/api/export/raw.csv");
        assertStatus(raw, 200, "raw.csv after scale");
        const list = await ctx.http.get("/api/surveys?status=submitted&from=2028-01-01&to=2028-12-31");
        assertStatus(list, 200, "2028 submitted list");
        assertEqual(list.json.surveys.length, SURVEY_COUNT, "2028 submitted survey count");
        const totalObs = list.json.surveys.reduce((sum, s) => sum + s.observationCount, 0);
        assertEqual(totalObs, SURVEY_COUNT * OBS_PER_SURVEY, "2028 observation count");
        return `surveys=${SURVEY_COUNT} obs=${SURVEY_COUNT * OBS_PER_SURVEY} createMs=${createMs} annualMs=${timings.join("/")} (ceiling=15000) species=${last.json.overall.speciesCount} oracle=match`;
      }
    }
  ]
};
