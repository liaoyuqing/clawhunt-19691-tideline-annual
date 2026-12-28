import { assert, assertEqual, assertStatus, parseCsv } from "../lib/harness.mjs";
import { OLD_RAW_HEADER, NEW_RAW_SUFFIX, RAW_HEADER } from "../lib/oracle.mjs";

export default {
  id: "smoke",
  title: "启动与旧功能冒烟",
  tests: [
    {
      id: "smoke-health", name: "健康检查", kind: "smoke",
      expected: "GET /api/health 返回 200 且 ok=true",
      async run(ctx) {
        const res = await ctx.http.get("/api/health");
        assertStatus(res, 200, "health status");
        assertEqual(res.json?.ok, true, "health ok");
        return "HTTP 200, ok=true";
      }
    },
    {
      id: "smoke-pages", name: "页面可访问", kind: "smoke",
      expected: "清单/新建/物种列表/物种详情页面返回 200，根路径跳转到清单",
      async run(ctx) {
        const list = await ctx.http.get("/surveys");
        assertStatus(list, 200, "/surveys");
        assert(list.text.includes("观测清单"), "/surveys should render the heading");
        assert(list.text.includes("data-testid=\"survey-row\""), "/surveys should render survey rows");
        for (const pagePath of ["/surveys/new", "/taxa", "/taxa/TL-001", "/taxa/TL-042"]) {
          const res = await ctx.http.get(pagePath);
          assertStatus(res, 200, pagePath);
        }
        const taxaPage = await ctx.http.get("/taxa");
        assert(taxaPage.text.includes("物种档案"), "/taxa heading");
        const taxonPage = await ctx.http.get("/taxa/TL-042");
        assert(taxonPage.text.includes("TL-042"), "taxon detail should show code");
        const root = await ctx.http.get("/");
        assert([200, 307, 308].includes(root.status), "/ should render or redirect");
        if (root.status !== 200) {
          assert(String(root.headers.get("location") ?? "").includes("/surveys"), "/ redirects to /surveys");
        }
        return "pages 200; / -> /surveys";
      }
    },
    {
      id: "smoke-catalog", name: "站点与物种基础数据", kind: "smoke",
      expected: "6 个站点按编号升序；物种含 TL-001..TL-009 与 TL-042",
      async run(ctx) {
        const stationsRes = await ctx.http.get("/api/stations");
        assertStatus(stationsRes, 200, "/api/stations");
        const stations = stationsRes.json?.stations ?? [];
        assertEqual(stations.length, 6, "station count");
        assertEqual(stations.map((s) => s.code).join(","), "S01,S02,S03,S04,S05,S06", "station order");
        const taxaRes = await ctx.http.get("/api/taxa");
        assertStatus(taxaRes, 200, "/api/taxa");
        const codes = (taxaRes.json?.taxa ?? []).map((t) => t.code);
        for (const code of ["TL-001", "TL-002", "TL-003", "TL-004", "TL-005", "TL-006", "TL-007", "TL-008", "TL-009", "TL-042"]) {
          assert(codes.includes(code), "missing base taxon " + code);
        }
        return `stations=6, taxa=${codes.length}`;
      }
    },
    {
      id: "smoke-raw", name: "原始导出可用", kind: "smoke",
      expected: "GET /api/export/raw.csv 返回 200 text/csv，前 10 列保持旧版列序",
      async run(ctx) {
        const res = await ctx.http.get("/api/export/raw.csv");
        assertStatus(res, 200, "raw.csv");
        assert(String(res.headers.get("content-type") ?? "").includes("text/csv"), "raw.csv content-type");
        const { header, rows } = parseCsv(res.text);
        assert(header.length >= OLD_RAW_HEADER.length, "raw header too short");
        for (let i = 0; i < OLD_RAW_HEADER.length; i += 1) {
          assertEqual(header[i], OLD_RAW_HEADER[i], `raw header column ${i + 1}`);
        }
        if (header.length > OLD_RAW_HEADER.length) {
          const tail = header.slice(OLD_RAW_HEADER.length);
          assertEqual(tail.join(","), NEW_RAW_SUFFIX.join(","), "raw header appended columns");
          assertEqual(header.join(","), RAW_HEADER.join(","), "raw header full order");
        }
        assert(rows.length >= 96, "raw.csv should include at least the base seed observations");
        return `headerCols=${header.length}, rows=${rows.length}`;
      }
    }
  ]
};
