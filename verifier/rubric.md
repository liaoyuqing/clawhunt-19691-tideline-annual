# verifier rubric · 用例、期望与判别逻辑

verifier 由契约出发设计：只驱动被选工程的 HTTP 接口、CSV 响应与真实浏览器页面；**不读取应用的 SQLite 表**、不导入被测应用源码，也不使用参考解做预期值来源。

## 运行方式

```text
node verifier/run.mjs --app-dir reference --out evidence/reference.json
node verifier/manifest.mjs
```

`run.mjs` 负责：临时数据目录 → `pnpm db:reset`（`--skip-reset` 可略）→ `pnpm build`（`--skip-build` 可略）→ 随机端口启动 → 健康等待 → 顺序跑套件 → `taskkill`/SIGTERM 清理。退出码：0 全绿；1 有用例失败；2 构建/启动等 setup 失败。

## 套件与用例

| 套件 | 用例数 | 性质 | 关键断言 | 主要失败对照 |
| --- | --- | --- | --- | --- |
| smoke | 4 | 冒烟 | 健康检查；清单/新建/物种/物种详情页面；6 站点；基础分类；raw.csv 旧列前缀 | 全部控制通过（说明基线正常） |
| baseline | 7 | 旧功能回归 | 建草稿→改草稿→观察增删→提交锁定→筛选→raw 旧列→旧物种页/API | control-created-at 的 `baseline-observations` 失败（按创建时间断代破坏旧行为） |
| annual-seed | 5 | 种子口径 | 2026 种子精确值（11/3/2/3/12，分站点）；2025（8/0/0/0/2）；与 raw.csv 独立重算一致；legacy 标记；12 分类与父子关系 | control-annual-parent 失败 3 项；hardcoded 在种子阶段可通过（这是其「规避」设计） |
| effort | 8 | 变更 01 | 草稿可缺项但提交必拒；10 类非法值 422 `EFFORT_INVALID` 字段；边界值；PATCH 合并校验；提交完整性；提交锁定；旧值保留；基础校验 | control-browser-only 失败 `effort-draft-may-omit`、`effort-draft-rejects-invalid`、`effort-patch-rules`、`effort-submit-requirements` 及迁移新规则 |
| taxon | 8 | 变更 02 | `taxa?date` 前后日精确集合；生效日前拒子码；生效日起拒父码；生效日前一天可提交；改期提交整体重验；种子 28 跨期草稿；历史 24 不改写；未知详情 404 | control-created-at 失败 `taxon-pre-split-rejects-children`、`taxon-boundary-submit`、`taxon-reschedule-revalidation`、`taxon-seed-cross-period-draft` 与 `ui-error-annual-taxa` |
| breeding | 4 | 变更 03 | 六码映射与 5 类非法码；raw.csv 保留 P1/C2 原码与表头；2027 精确值（全体 7/1/2/3/0；四站点不同；全体去重）；详情字段 | control-annual-parent、control-hardcoded 失败 `breeding-annual-exclusive` |
| annual | 7 | 变更 04 | 动态 2026/2027 与 raw oracle 对账；8 类坏年份 400 `BAD_YEAR`；空年份全零；两次响应逐字节稳定；JSON 结构与站点顺序；annual.csv 表头/7 行/逐格 oracle/文件名 | control-annual-parent 失败 3 项；hardcoded 失败 3 项 |
| csv | 4 | 原始导出兼容 | 表头精确 14 列；raw 行与 API 详情（旧列+新列）逐字段一致；含逗号/引号/换行字段可还原且草稿保留；raw 行数=观察总和；种子 8 的 2000/0 与种子 24 的 TL-042 行保留 | 初始版失败（缺新列/缺日期生效规则） |
| ui | 2 | 交互 | 390px 窄屏键盘筛选→新建→stationary 隐藏路程→traveling 显示→建单→改期后下拉由 TL-042 变为 TL-042A/B→保存→加 C1 观察→提交→无横向溢出；跨期草稿提交显示 TAXON_RETIRED 且仍草稿；/annual 切年与链接；/taxa/TL-042 未细分与两个子种链接 | control-created-at 失败 `ui-error-annual-taxa`（错误路径在录观察阶段被破坏） |
| persistence | 1 | 持久化 | 创建/提交 2029 清单并重启服务：详情、raw 行、2029 年报逐字节不变，且与 oracle 一致 | control-hardcoded 失败（硬编码年报不含新数据） |
| performance | 1 | 规模 | 通过 HTTP 创建 80 清单×4 观察（2028）；annual 三次均与 oracle 一致；最大耗时 < 15000ms 宽松上限；annual.csv 行一致；清单数/观察数正确 | control-annual-parent、hardcoded 失败 |
| migration | 3 | 旧库升级 | 以 `initial` 的 `db:reset` 生成 v1 库，再执行被测工程 `pnpm db:migrate`：24 清单/96 观察保留；5/7/8 legacy-incomplete；24 保持父码历史提交；分类 12 个含子种；raw 14 列 96 行；2025/2026 年报与 oracle 一致且 2026 复合记录>0；迁移库上新规则生效 | control-browser-only 失败 `migration-new-rules-active`；control-annual-parent/hardcoded 失败 `migration-raw-and-annual` |

合计 54 个用例（smoke 4 + business 50）。`run.mjs` 报告中冒烟与业务分开计数。

## 独立 oracle

`verifier/lib/oracle.mjs` 从被测工程自己的 `GET /api/export/raw.csv` 解析每一行观察，再独立执行：

1. 只保留 `status=submitted`、年份匹配、强度按 `CHANGES/01` 合法（`duration` 为 1–1440 整数；`stationary` 距离为空；`traveling` 距离为 1–100000 整数）；
2. 按分类接口的父子关系识别复合父码；父码行只进 `compositeRecords`；
3. 叶种按物种去重，繁殖码按 P/R/C 取最高等级互斥计数；
4. 分别算全体与 6 个站点并按 `stationCode` 升序输出；
5. 用同一预期生成 annual.csv 的 7 行并与接口 CSV 逐格比较。

另外，种子 2025/2026 精确值由独立离线脚本按种子定义计算后写死为第二重预期，不来自参考解运行时输出。

## 对照矩阵（真实运行结果）

| 对象 | 总用例 | 通过 | 失败 | 失败 test id |
| --- | --- | --- | --- | --- |
| reference | 54 | 54 | 0 | — |
| variants/alt | 54 | 54 | 0 | — |
| initial（仅 smoke+baseline） | 11 | 11 | 0 | — |
| initial（全量） | 54 | 15 | 39 | 见 `evidence/initial-full.json` |
| control-browser-only | 54 | 49 | 5 | effort-draft-may-omit, effort-draft-rejects-invalid, effort-patch-rules, effort-submit-requirements, migration-new-rules-active |
| control-created-at | 54 | 48 | 6 | baseline-observations, taxon-pre-split-rejects-children, taxon-boundary-submit, taxon-reschedule-revalidation, taxon-seed-cross-period-draft, ui-error-annual-taxa |
| control-annual-parent | 54 | 45 | 9 | annual-seed-2026, annual-seed-2025, annual-seed-oracle, breeding-annual-exclusive, annual-oracle-2026, annual-oracle-2027, annual-csv-oracle, performance-scale-annual, migration-raw-and-annual |
| control-hardcoded-annual | 54 | 47 | 7 | breeding-annual-exclusive, annual-oracle-2026, annual-oracle-2027, annual-csv-oracle, persistence-restart, performance-scale-annual, migration-raw-and-annual |

每个 JSON 报告逐用例记录 `id`、`name`、`kind`（smoke/business）、`expected`、`actual`（通过时的实测摘要）、`status`、`error`（失败时）、`durationMs`，以及套件级和总体 `summary.exitCode`。

## 设计说明与边界

- **黑盒**：除迁移套件调用 `pnpm db:migrate` 外，所有断言都走 HTTP/CSV/页面；verifier 不打开 SQLite 文件。迁移套件先用 `initial` 的公开命令生成 v1 库再调用被测工程公开的 `pnpm db:migrate`，不读取表结构做断言，只通过接口观察结果。
- **数据隔离**：每轮运行在系统临时目录建数据目录，`TL_DATA_DIR` 注入子进程；启动/停止/重启由 `run.mjs` 管理，不依赖固定端口。
- **测试创建的数据**：除了读取种子，用例还会通过 HTTP 创建记录；动态年报断言始终与「当时刻 raw.csv」的 oracle 对账，因此不会被前序写入干扰。种子精确值断言放在 annual-seed（仅 smoke/baseline 之后），此时尚未写入 2025/2026 新记录。
- **性能口径**：规模套件验证 80 清单/320 观察下结果与 CSV 正确性，并要求单次 annual 请求小于 15000ms 的宽松上限；不设毫秒级硬门槛、不做 SQL 次数插桩。提案中提到的「查询次数」在本实现中以「规模数据结果正确性 + 宽松时延上界」代替，属于已知简化。
- **UI 环境**：使用 `playwright-core` 启动本机 Edge/Chrome；无浏览器时整套 UI 失败并在报告中给出安装提示，可用 `--skip-ui` 明确跳过（报告中不会出现这两个用例，覆盖范围相应缩小）。截图仅在传入 `--shots-dir` 时写入。
- **人工签核**：自动报告不等于独立工程师签名；交付复核时如需人工签核，应另行记录。

## 独立设计复核（v2 返修）

- 复核入口：`verifier/review.mjs`（报告 schema `tideline-independent-review/1`）；说明见 `verifier/REVIEW.md`，机器可读清单见 `verifier/review-manifest.json`。
- 复核范围：既有 12 套件 54 用例 + 独立合同条款 C01–C31（按 `TASK.md` 第 58–61、66–70、74–79、83–85、89–106、110–118 行与 `CHANGES/01-04` 推导）。
- 复核方法：只经 HTTP/CSV/390px 真实页面驱动；`review.mjs` 自带 RFC 4180 CSV 解析、HTTP 客户端、服务生命周期与从 `raw.csv` 重算年报的 `oracleYear()`，不导入 `verifier/lib` 或参考解代码；迁移条款调用公开 `db:reset`/`db:migrate`，不读取 SQLite 表。
- 预期结果来源：逐条引用契约条文（报告中的 `source` 字段），不使用参考解输出作为预期；种子精确值仅作第二重校验。
- 实际结果：`reference` 31/31、`variants/alt` 31/31（退出码 0），见 `evidence/v2-review-reference.json`、`evidence/v2-review-alt.json`；官方 54 用例在 package 与 clean 副本上均复跑（`evidence/v2-package-*.json`、`evidence/v2-clean-*.json`）。
- 复核发现：原 54 用例存在 G1 迁移二次幂等、G2 raw.csv 升序、G3 清单列表降序、G4 年报顶层键精确集合、G5 非法 id/未知 URL 404、G6 390px 年报横向溢出未断言等覆盖缺口，已由 C03/C04/C18/C24/C29/C31 补齐并全部通过；G7（manifest 扫描跳过自身）记录为已知边界。旧 `evidence/*.json` 与 54 用例未改动，原始自测保留。
- 复核主体为 AI 复核代理，**未取得人类签核**；报告 `humanSignOff=false`、`executedBy=ai-review-agent`，不含任何签名、姓名或个人信息。

## 独立复核（盲测独立复核代理）

- 复核主体：独立复核 AI 代理（`reviewer=independent-review-agent`、`humanSignOff=false`），**不是人类工程师，未取得人类签核**；不补造签名、姓名或个人信息。该节与上节 `verifier/review.mjs`（v2 自评复核，31 条款 C01–C31）是两套并行复核，互不改写。
- 复核范围：29 条款 C01–C29，覆盖 7 维度——回归 4（C01 C02 C28 C29）、功能 12（C03–C11 C14 C15 C16 C17）、正确性 2（C12 C13）、性能 1（C18）、交互 5（C19–C23）、持久化 1（C24）、迁移 3（C25–C27）；被测为 7 个匿名工程 app-a…app-g。
- 方法：独立复核代理在只含 ORDER/TASK/CHANGES/01-04 与 7 个匿名工程的干净房间里，从契约原文重新设计自包含黑盒复核器 `verifier/independent/indep-review.mjs`（不 import 被测代码、不 import 交付 verifier）；只读 HTTP/CSV/390px 页面与公开 `scripts/reset-db.mjs`、`scripts/migrate.mjs`，不读 SQLite；独立 raw.csv oracle 重算年报逐格对账；每 app 独立临时数据目录与端口，结束后清理进程树；预期值不取自参考解。
- 逐 app 实际结果（同一 verifier 同一轮，见 `evidence/independent/`）：

| 被测 | 推断角色 | 通过/总数 | 失败条款 | 退出码 | 耗时 |
| --- | --- | --- | --- | --- | --- |
| app-a | reference 候选 | 29/29 | — | 0 | 59.6s |
| app-b | equivalent 候选 | 29/29 | — | 0 | 58.1s |
| app-c | initial 候选 | 2/29 | 除 C27、C28 外全部 | 1 | 59.7s |
| app-d | mutant 候选 | 24/29 | C03 C04 C05 C21 C26 | 1 | 71.1s |
| app-e | mutant 候选 | 25/29 | C07 C08 C09 C21 | 1 | 76.7s |
| app-f | mutant 候选 | 26/29 | C13 C18 C26 | 1 | 63.4s |
| app-g | mutant 候选 | 26/29 | C13 C18 C26 | 1 | 58.5s |

- 发现与对应契约：app-a 与 app-b 两种不同正确实现均 29/29，证明无过度绑定单一实现（AC4）；app-c 仅过 C27 迁移幂等与 C28 错误结构，证明残缺实现必败；app-d 写入/提交不做强度校验，失在 C03/C04/C05（CHANGES/01 强度取值、PATCH 合并、提交必填）+C21（UI 错误提示）+C26（迁移后新规则）；app-e 分类生效边界反了，失在 C07/C08/C09（CHANGES/02 按 surveyDate 校验、改期重验、历史保留）+C21；app-f 年报按观察行计数而非按物种取最高级，失在 C13/C18/C26（CHANGES/03/04 年报口径，独立 oracle 与规模/迁移对账）；app-g 年报读陈旧缓存，失在 C13/C18/C26。角色均为黑盒实测推断，不是身份对照表。
- 性能实测：追加 300 张已提交清单后，通过实现年报 JSON/CSV 为 5–9ms、raw.csv 为 8–9ms，造数 8.8–11.3s，总耗时均 < 13.5s（预算 15000ms）。
- 边界：黑盒验收不审源码/安全；不验证 ORDER AC5 来源授权文件（由本仓 PROVENANCE.csv 与 `verifier/manifest.mjs` 的 provenance-hashes/secret-pattern-scan 覆盖）；未做跨机基准校准；未覆盖并发写入、>300 追加清单、非 Edge 浏览器、真实网络部署。复现命令与入口见 `verifier/independent/README.md`，原始报告见 `verifier/independent/INDEPENDENT-REVIEW.md`。
