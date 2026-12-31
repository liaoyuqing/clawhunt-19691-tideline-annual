# verifier 设计独立复核记录（v2 返修）

> 复核主体：AI 复核代理（独立于参考解与既有 verifier 实现视角），**未取得人类签核，不包含任何签名、姓名或工号**。本文件是机器可读复核的说明文档，与 `verifier/review-manifest.json`、`evidence/v2-review-reference.json`、`evidence/v2-review-alt.json` 配套。

## 1. 复核范围

| 层级 | 对象 | 数量 | 依据 |
| --- | --- | --- | --- |
| 原验收套件 | `verifier/suites/01-12`（smoke/baseline/annual-seed/effort/taxon/breeding/annual/csv/ui/persistence/performance/migration） | 12 套件 54 用例 | `TASK.md`、`CHANGES/01-04.md`、`rubric.md`、`verifier/rubric.md` |
| 独立复核入口 | `verifier/review.mjs` 的合同条款 C01–C31 | 31 条（含 8 条契约缺口补充） | 仅从 `TASK.md` 接口/页面契约与 `CHANGES/01-04` 推导预期 |
| 对照矩阵 | `reference`、`variants/alt`、`initial`、四个 `controls/*` | 7 个被测工程 | 原 `evidence/*.json` + v2 实跑 |
| 独立 oracle | `verifier/review.mjs` 内 `oracleYear()`：从被测工程 `GET /api/export/raw.csv` 重算年报；原 `verifier/lib/oracle.mjs` | 2 份独立实现 | 不读取应用 SQLite 表，不导入 `reference/` 源码 |

## 2. 复核方法

1. **契约出发而非实现出发**：预期值逐条引自 `TASK.md` 具体行（如第 58–61、66–70、74–79、83–85、89–106、110–118 行）与 `CHANGES/01-04.md`，不把参考解输出当预期。
2. **黑盒驱动**：复核入口只经受测应用 HTTP 接口、CSV 响应与 Playwright 真实页面（390px 视口）；除迁移条款调用公开命令 `db:reset`/`db:migrate` 外不触碰数据库文件。
3. **独立实现**：`review.mjs` 自带 CSV 解析（RFC 4180 状态机）、HTTP 客户端、服务生命周期管理、年报聚合 oracle 与浏览器辅助，不复用 `verifier/lib/*` 或 `verifier/suites/*`。
4. **数据隔离**：每次运行在系统临时目录建 `TL_DATA_DIR`，动态创建测试数据后以「当时刻 raw.csv」为 oracle 对账，避免前序写入污染。
5. **可复现命令**：

```text
node verifier/review.mjs --app-dir reference --out evidence/v2-review-reference.json
node verifier/review.mjs --app-dir variants/alt --out evidence/v2-review-alt.json
node verifier/review.mjs --app-dir reference --only C19,C24,C29   # 单独重跑某条
```

复核报告 schema 为 `tideline-independent-review/1`，逐条记录 `id`、`area`、`title`、`source`（契约出处）、`expected`、`status`、`actual`、`error`、`durationMs`，顶层 `reviewType=independent-contract-review`、`executedBy=ai-review-agent`、`humanSignOff=false`。

## 3. 逐项核对结果（2026-12-31 实跑）

### 3.1 官方 12 套件 54 用例（`verifier/run.mjs`）

| 对象 | 结果 | 退出码 | 证据 |
| --- | --- | --- | --- |
| reference | 54/54 | 0 | `evidence/v2-package-reference.json`、`evidence/v2-clean-reference.json` |
| variants/alt | 54/54 | 0 | `evidence/v2-package-alt.json`、`evidence/v2-clean-alt.json` |
| initial（smoke+baseline） | 11/11 | 0 | `evidence/v2-package-initial-baseline.json`、`evidence/v2-clean-initial-baseline.json` |
| initial（全量） | 15/54（39 败，预期） | 1 | `evidence/v2-package-initial-full.json`、`evidence/v2-clean-initial-full.json` |
| control-browser-only | 49/54（5 败） | 1 | `evidence/v2-package-control-browser-only.json` |
| control-created-at | 48/54（6 败） | 1 | `evidence/v2-package-control-created-at.json` |
| control-annual-parent | 45/54（9 败） | 1 | `evidence/v2-package-control-annual-parent.json` |
| control-hardcoded-annual | 47/54（7 败） | 1 | `evidence/v2-package-control-hardcoded-annual.json` |

### 3.2 独立复核条款 C01–C31

| 条款 | 领域 | 核对内容 | reference | alt |
| --- | --- | --- | --- | --- |
| C01–C04 | 基线/回归 | 健康检查与旧页面、草稿 CRUD 与提交锁定、清单列表 DESC 排序与筛选、统一错误结构与 404 | PASS | PASS |
| C05–C11 | 变更 01 强度 | 草稿缺项可存提交必拒、非法载荷逐项 422、边界 1/1440、PATCH 合并校验、提交完整性、legacy 原值保留、基础校验 | PASS | PASS |
| C12–C15 | 变更 02 分类 | 按日期物种集合与档案字段、父子互斥、边界提交与改期重验、种子 #28/#24 | PASS | PASS |
| C16 | 变更 03 繁殖 | 六码映射、空值、非法码、详情字段 | PASS | PASS |
| C17–C22 | 变更 04 年报 | 空年份、JSON 顶层/嵌套键精确集合、动态 2026/2027 与 raw oracle 对账、年份非法 400×8、annual.csv 表头/7 行/逐格/响应头、确定性 | PASS | PASS |
| C23–C26 | 原始导出 | 14 列表头、raw 行数=观察总和与日期/清单/观察 id 升序、14 列逐字段 API 对照、RFC 4180 往返 | PASS | PASS |
| C27 | 性能 | 80 清单×4 观察（2028）三次年报均等于 oracle，单次耗时远低于 15000ms 上界 | PASS | PASS |
| C28 | 持久化 | 新提交 2029 数据重启后详情/raw/年报不变且等于 oracle | PASS | PASS |
| C29 | 迁移/幂等 | v1 库（24 清单/96 观察）就地迁移一行不丢、新规则生效、连续第二次 `db:migrate` 幂等 | PASS | PASS |
| C30–C31 | 交互 | 390px 筛选/新建/改期下拉更新/保存/加 C1 观察/提交；错误提示 TAXON_RETIRED；/annual 390px 无横向溢出；/taxa/TL-042 未细分与子种链接 | PASS | PASS |

实跑结果：`reference` 31/31 通过、`variants/alt` 31/31 通过（退出码均为 0），详见 `evidence/v2-review-reference.json`、`evidence/v2-review-alt.json`。

## 4. 复核发现（已知缺口与本次处置）

| 编号 | 原 verifier 缺口（发现） | 本次处置 |
| --- | --- | --- |
| G1 | `migration` 套件未断言第二次 `db:migrate` 幂等（`TASK.md` 第 25 行） | 新增 C29：连续执行两次 `db:migrate`，第二次退出 0 且 24+1 清单、96+1 观察、年报文本不变，已 PASS |
| G2 | `csv` 套件未断言 `raw.csv` 按巡护日期、清单 id、观察 id 升序（`TASK.md` 第 105 行） | 新增 C24：逐行核对日期/清单序与多观察清单的观察 id 顺序，已 PASS |
| G3 | `baseline` 套件未断言 `/api/surveys` 的 `surveyDate DESC, id DESC` 排序（第 61 行） | 新增 C03：对返回列表逐对校验排序并测筛选，已 PASS |
| G4 | `annual` 的 `json-shape` 只查键存在与整数，未断言顶层键精确集合（第 92–101 行） | 新增 C18：顶层、`overall`、每站点键集合精确相等，已 PASS |
| G5 | 非法 id、未知 URL 的 404 仅测未知物种详情（第 59 行） | 新增 C04：`/api/surveys/999999`、`/api/surveys/abc`、未知 API 与未知页面 404，已 PASS |
| G6 | `ui` 套件未在 390px 下断言 `/annual` 无横向溢出（第 118 行） | 新增 C31：390px `/annual?year=2027` 溢出量实测 0px、6 站点行、`data-year=2027`，已 PASS |
| G7 | `manifest.mjs` 的 secret-pattern-scan 跳过 manifest 自身 | 记录为已知边界（该文件只含模式定义，不含真实凭据）；不影响交付，未改动旧检查 |

上述缺口均通过**新增** `verifier/review.mjs` 与两份证据 JSON 覆盖，**未改动既有 54 用例与旧 `evidence/*.json`**（保留原始自测）。另：复核实测发现 `GET /api/surveys?from=2026-02-30` 返回 422 且 `fields=["surveyDate"]`，符合 `TASK.md` 第 58、60 行（fields 含导致错误的字段名）与 `VALIDATION_ERROR` 语义，已在 C03 按契约接受 `from` 或 `surveyDate` 任一字段名。

## 5. 修订记录（v2）

- v1 复核（`work/19691/REVIEW.md` 旧版）：原 verifier 由交付代理按契约实现，未见第二位工程师人工签核。
- v2（本次）：新增 `verifier/review.mjs` 独立复核入口、本文件、`verifier/review-manifest.json`、`verifier/rubric.md` 复核章节、`evidence/v2-*` 实跑报告；既有 54 用例、旧 `evidence/*.json`、`README.md` 旧实测表保持不动（除新增说明外不改旧事实）。
- 未补造任何签名或个人信息；`humanSignOff=false` 如实保留，待主会话/人工复核决定平台提交。
