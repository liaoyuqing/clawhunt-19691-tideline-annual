import { assert, assertEqual, assertDeepEqual, assertStatus, assertApiError, parseCsv } from "../lib/harness.mjs";
import { oracleAnnual, pickAnnual, ANNUAL_HEADER, expectedAnnualCsvRows } from "../lib/oracle.mjs";

export default {
  id: "annual",
  title: "变更 04 · 年报 JSON 与 CSV",
  tests: [
    {
      id: "annual-oracle-2026", name: "动态 2026 年报与独立重算一致", kind: "business",
      expected: "/api/annual?year=2026 等于从 raw.csv 独立聚合的结果（含前序用例新增清单）",
      async run(ctx) {
        const res = await ctx.http.get("/api/annual?year=2026");
        assertStatus(res, 200, "annual 2026");
        const expected = await oracleAnnual(ctx.http, 2026);
        assertDeepEqual(pickAnnual(res.json), expected, "annual 2026 oracle");
        return `overall species=${res.json.overall.speciesCount}, composite=${res.json.overall.compositeRecords}`;
      }
    },
    {
      id: "annual-oracle-2027", name: "动态 2027 年报与独立重算一致", kind: "business",
      expected: "/api/annual?year=2027 等于独立聚合结果",
      async run(ctx) {
        const res = await ctx.http.get("/api/annual?year=2027");
        assertStatus(res, 200, "annual 2027");
        const expected = await oracleAnnual(ctx.http, 2027);
        assertDeepEqual(pickAnnual(res.json), expected, "annual 2027 oracle");
        return "2027 matches oracle";
      }
    },
    {
      id: "annual-bad-year", name: "年份参数校验", kind: "business",
      expected: "缺失/1999/2101/非整数/非四位年份返回 400 BAD_YEAR；annual.csv 非法年份同样 400",
      async run(ctx) {
        for (const query of ["", "?year=", "?year=1999", "?year=2101", "?year=2026.5", "?year=abc", "?year=026", "?year=20260"]) {
          const res = await ctx.http.get("/api/annual" + query);
          assertApiError(res, 400, "BAD_YEAR", `annual${query}`, ["year"]);
        }
        const csvRes = await ctx.http.get("/api/annual.csv?year=1999");
        assertApiError(csvRes, 400, "BAD_YEAR", "annual.csv year 1999", ["year"]);
        return "8 bad JSON queries + 1 bad CSV query rejected with 400 BAD_YEAR";
      }
    },
    {
      id: "annual-empty-year", name: "空年份为零", kind: "business",
      expected: "2030 无数据：200，全体全 0，站点 6 行按编号升序且全 0",
      async run(ctx) {
        const res = await ctx.http.get("/api/annual?year=2030");
        assertStatus(res, 200, "annual 2030");
        const expected = await oracleAnnual(ctx.http, 2030);
        assertDeepEqual(pickAnnual(res.json), expected, "annual 2030 zeros");
        assertDeepEqual(res.json.overall, { speciesCount: 0, possible: 0, probable: 0, confirmed: 0, compositeRecords: 0 }, "overall zeros");
        assertEqual(res.json.stations.map((s) => s.stationCode).join(","), "S01,S02,S03,S04,S05,S06", "station order");
        return "2030 all zeros, 6 stations";
      }
    },
    {
      id: "annual-deterministic", name: "重算确定性", kind: "business",
      expected: "连续两次请求 /api/annual 与 /api/annual.csv 的文本完全一致",
      async run(ctx) {
        const a1 = await ctx.http.get("/api/annual?year=2026");
        const a2 = await ctx.http.get("/api/annual?year=2026");
        assertStatus(a1, 200, "annual first");
        assertEqual(a1.text, a2.text, "annual JSON deterministic");
        const c1 = await ctx.http.get("/api/annual.csv?year=2026");
        const c2 = await ctx.http.get("/api/annual.csv?year=2026");
        assertStatus(c1, 200, "annual.csv first");
        assertEqual(c1.text, c2.text, "annual.csv deterministic");
        return "JSON and CSV stable across two calls";
      }
    },
    {
      id: "annual-json-shape", name: "年报 JSON 契约结构", kind: "business",
      expected: "顶层含 year/overall/stations；成员为整数；站点点名与站点接口一致并按编号升序",
      async run(ctx) {
        const res = await ctx.http.get("/api/annual?year=2026");
        assertStatus(res, 200, "annual 2026");
        const report = res.json;
        assertEqual(report.year, 2026, "year");
        for (const key of ["speciesCount", "possible", "probable", "confirmed", "compositeRecords"]) {
          assert(Number.isInteger(report.overall[key]), `overall.${key} must be an integer`);
        }
        assert(Array.isArray(report.stations) && report.stations.length === 6, "six station rows");
        const stationsRes = await ctx.http.get("/api/stations");
        assertStatus(stationsRes, 200, "stations");
        const byCode = Object.fromEntries(stationsRes.json.stations.map((s) => [s.code, s.name]));
        const codes = report.stations.map((s) => s.stationCode);
        assertDeepEqual(codes, ["S01", "S02", "S03", "S04", "S05", "S06"], "station order");
        for (const station of report.stations) {
          assertEqual(station.stationName, byCode[station.stationCode], `station name ${station.stationCode}`);
          for (const key of ["speciesCount", "possible", "probable", "confirmed", "compositeRecords"]) {
            assert(Number.isInteger(station[key]), `station.${key} must be an integer`);
          }
        }
        return "shape ok, six stations sorted";
      }
    },
    {
      id: "annual-csv-oracle", name: "年度 CSV 与 JSON/独立重算一致", kind: "business",
      expected: "annual.csv 表头 9 列；overall 行 + 6 站点行；2026/2027 与独立重算逐格一致；Content-Disposition 含 annual-<year>.csv",
      async run(ctx) {
        for (const year of [2026, 2027]) {
          const res = await ctx.http.get(`/api/annual.csv?year=${year}`);
          assertStatus(res, 200, `annual.csv ${year}`);
          assert(String(res.headers.get("content-type") ?? "").includes("text/csv"), "annual.csv content-type");
          assert(String(res.headers.get("content-disposition") ?? "").includes(`annual-${year}.csv`), "annual.csv content-disposition");
          const { header, rows } = parseCsv(res.text);
          assertDeepEqual(header, ANNUAL_HEADER, "annual.csv header");
          const expected = await oracleAnnual(ctx.http, year);
          assertDeepEqual(rows, expectedAnnualCsvRows(expected), `annual.csv rows ${year}`);
          assertEqual(rows.length, 7, "overall + 6 station rows");
          assertDeepEqual(rows.slice(1).map((r) => r[2]), ["S01", "S02", "S03", "S04", "S05", "S06"], "CSV station order");
        }
        return "annual.csv 2026/2027 match oracle, 7 rows each";
      }
    }
  ]
};
