import { assert, assertEqual, assertDeepEqual, assertStatus } from "../lib/harness.mjs";
import { oracleAnnual, pickAnnual } from "../lib/oracle.mjs";
import { getSurvey } from "../lib/factories.mjs";

const STATIONS = [
  ["S01", "北堤盐沼"], ["S02", "红树岔口"], ["S03", "芦汀浅滩"],
  ["S04", "旧盐田"], ["S05", "外滩沙嘴"], ["S06", "潮沟苇塘"]
];

function expectedReport(year, overall, stations) {
  return {
    year,
    overall,
    stations: STATIONS.map(([code, name], index) => ({ stationCode: code, stationName: name, ...stations[index] }))
  };
}

export default {
  id: "annual-seed",
  title: "种子数据的年报口径",
  tests: [
    {
      id: "annual-seed-2026", name: "2026 种子年报精确值", kind: "business",
      expected: "全体 species=11, possible=3, probable=2, confirmed=3, composite=12；各站点按编号升序",
      async run(ctx) {
        const res = await ctx.http.get("/api/annual?year=2026");
        assertStatus(res, 200, "GET /api/annual?year=2026");
        const expected = expectedReport(2026,
          { speciesCount: 11, possible: 3, probable: 2, confirmed: 3, compositeRecords: 12 },
          [
            { speciesCount: 9, possible: 1, probable: 1, confirmed: 1, compositeRecords: 0 },
            { speciesCount: 3, possible: 0, probable: 0, confirmed: 0, compositeRecords: 2 },
            { speciesCount: 5, possible: 0, probable: 0, confirmed: 0, compositeRecords: 6 },
            { speciesCount: 2, possible: 1, probable: 0, confirmed: 0, compositeRecords: 2 },
            { speciesCount: 8, possible: 1, probable: 1, confirmed: 2, compositeRecords: 2 },
            { speciesCount: 4, possible: 0, probable: 0, confirmed: 0, compositeRecords: 0 }
          ]
        );
        assertDeepEqual(pickAnnual(res.json), expected, "2026 seed annual report");
        return "2026 overall: 11/3/2/3/12, stations sorted";
      }
    },
    {
      id: "annual-seed-2025", name: "2025 种子年报精确值", kind: "business",
      expected: "全体 species=8, possible=0, probable=0, confirmed=0, composite=2",
      async run(ctx) {
        const res = await ctx.http.get("/api/annual?year=2025");
        assertStatus(res, 200, "GET /api/annual?year=2025");
        const expected = expectedReport(2025,
          { speciesCount: 8, possible: 0, probable: 0, confirmed: 0, compositeRecords: 2 },
          [
            { speciesCount: 3, possible: 0, probable: 0, confirmed: 0, compositeRecords: 1 },
            { speciesCount: 4, possible: 0, probable: 0, confirmed: 0, compositeRecords: 0 },
            { speciesCount: 3, possible: 0, probable: 0, confirmed: 0, compositeRecords: 1 },
            { speciesCount: 0, possible: 0, probable: 0, confirmed: 0, compositeRecords: 0 },
            { speciesCount: 0, possible: 0, probable: 0, confirmed: 0, compositeRecords: 0 },
            { speciesCount: 0, possible: 0, probable: 0, confirmed: 0, compositeRecords: 0 }
          ]
        );
        assertDeepEqual(pickAnnual(res.json), expected, "2025 seed annual report");
        return "2025 overall: 8/0/0/0/2";
      }
    },
    {
      id: "annual-seed-oracle", name: "种子年报与 raw.csv 独立重算一致", kind: "business",
      expected: "2025 与 2026 的 /api/annual 均等于 verifier 从 raw.csv 独立聚合的结果",
      async run(ctx) {
        for (const year of [2025, 2026]) {
          const res = await ctx.http.get(`/api/annual?year=${year}`);
          assertStatus(res, 200, `GET /api/annual?year=${year}`);
          const expected = await oracleAnnual(ctx.http, year);
          assertDeepEqual(pickAnnual(res.json), expected, `oracle annual ${year}`);
        }
        return "2025, 2026 match oracle";
      }
    },
    {
      id: "annual-seed-legacy-status", name: "历史强度缺项/越界标记", kind: "business",
      expected: "种子 5/7/8 标记 legacy-incomplete 并保留原值；24 为有效强度且有 TL-042 观察；25/26/27/29 有效",
      async run(ctx) {
        const s5 = await getSurvey(ctx.http, 5);
        assertEqual(s5.survey.effortStatus, "legacy-incomplete", "survey 5 effortStatus");
        assertEqual(s5.survey.durationMinutes, 120, "survey 5 duration preserved");
        assertEqual(s5.survey.distanceMeters, 3100, "survey 5 distance preserved");
        const s7 = await getSurvey(ctx.http, 7);
        assertEqual(s7.survey.effortStatus, "legacy-incomplete", "survey 7 effortStatus");
        const s8 = await getSurvey(ctx.http, 8);
        assertEqual(s8.survey.effortStatus, "legacy-incomplete", "survey 8 effortStatus");
        assertEqual(s8.survey.durationMinutes, 2000, "survey 8 duration preserved");
        assertEqual(s8.survey.distanceMeters, 0, "survey 8 distance preserved");
        const s24 = await getSurvey(ctx.http, 24);
        assertEqual(s24.survey.status, "submitted", "survey 24 submitted");
        assertEqual(s24.survey.effortStatus, "valid", "survey 24 effort valid");
        assert(s24.observations.some((o) => o.taxonCode === "TL-042"), "survey 24 keeps TL-042 observation");
        for (const id of [25, 26, 27, 29]) {
          const detail = await getSurvey(ctx.http, id);
          assertEqual(detail.survey.effortStatus, "valid", `survey ${id} effortStatus`);
          assertEqual(detail.survey.status, "submitted", `survey ${id} status`);
        }
        return "legacy 5/7/8 flagged; 24/25/26/27/29 valid";
      }
    },
    {
      id: "annual-seed-taxa-split", name: "种子分类拆分结构", kind: "business",
      expected: "12 个分类档案；TL-042 为非叶种；TL-042A/B 的 parentCode 为 TL-042",
      async run(ctx) {
        const res = await ctx.http.get("/api/taxa");
        assertStatus(res, 200, "GET /api/taxa");
        const taxa = res.json.taxa;
        assertEqual(taxa.length, 12, "taxon count");
        const parent = taxa.find((t) => t.code === "TL-042");
        assert(parent, "TL-042 must exist");
        assertEqual(parent.isLeaf, false, "TL-042 isLeaf");
        for (const code of ["TL-042A", "TL-042B"]) {
          const child = taxa.find((t) => t.code === code);
          assert(child, `${code} must exist`);
          assertEqual(child.parentCode, "TL-042", `${code} parentCode`);
          assertEqual(child.isLeaf, true, `${code} isLeaf`);
        }
        return "taxa=12, TL-042 composite, children linked";
      }
    }
  ]
};