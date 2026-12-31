# 独立复核报告：Clawhunt 订单 19691 的 verifier 设计复核

**复核主体**：独立复核 AI 代理（reviewer=independent-review-agent）；非人类工程师，**未取得人类签核**（humanSignOff=false）。本报告仅代表 AI 复核结论，不替代人类验收。

## 1. 复核范围

依据 ORDER.md（验收标准原文 5 条）、TASK.md 与 CHANGES/01-04.md 的契约原文，独立设计 29 条条款（C01–C29），覆盖 7 个维度：

| 维度 | 条款 | 数量 |
|---|---|---|
| 回归（旧功能/流程/错误结构/reset 幂等） | C01 C02 C28 C29 | 4 |
| 功能（强度/分类/繁殖/年报与导出） | C03–C11 C14 C15 C16 C17 | 12 |
| 正确性（JSON 精确结构、独立 oracle 逐格对账、年份/空年） | C12 C13 | 2 |
| 性能（规模数据下年报与导出，预算 15000ms） | C18 | 1 |
| 交互（testid、错误提示、导航、390px 窄屏） | C19–C23 | 5 |
| 持久化（重启后一致） | C24 | 1 |
| 旧库迁移（就地升级、新规则可用、重复幂等） | C25–C27 | 3 |
| **合计** | | **29** |

被复核对象为 7 个匿名被测应用 app-a…app-g，只读其公开 HTTP/CSV/页面与公开脚本 scripts/reset-db.mjs、scripts/migrate.mjs；不读其数据库、不读任何既有 verifier 或评审文档。每个 app 的角色（reference/equivalent/initial/mutant 候选）均为**黑盒行为实测推断**，不来自身份对照表。

## 2. 方法

- **契约出发**：预期值只从 TASK.md 与四封变更信推导，不读被测实现、不反推预期。
- **黑盒驱动**：自包含 ESM indep-review.mjs（Node 22，仅用 input 根目录 playwright-core 与本机 Edge），不 import 被测代码、不读 SQLite；除公开 reset/migrate 脚本外只走 HTTP、CSV 与页面。
- **独立 oracle**：从 GET /api/export/raw.csv 解析 14 列并按 RFC4180 还原，按契约口径（submitted + 新强度有效 + surveyDate 在该年；叶种 TL-001..009/042A/042B 全范围取最高繁殖等级互斥；TL-042 父码行只计 compositeRecords）重算年报 overall 与 6 站并逐格对账。raw.csv 的列序/全量/排序/旧列值先由 C16 独立校验，oracle 不与被测共享统计代码。另以种子事实核对 #24/#26 历史父码保留、#28 跨期草稿行为。
- **隔离与清理**：每个 app 独立临时 TL_DATA_DIR 与独立端口，跑前 db:reset，结束时终止进程树；同一 verifier、同一轮顺序执行 7 个 app。
- **迁移条款**：用公开 reset-db 的基线结构（24 清单/96 观察/10 分类/6 站）构造旧 v1 库，再调公开 scripts/migrate.mjs 就地升级并验证。

## 3. 逐 app 实际结果（同一次最终运行，同一 verifier）

| app | 实测角色 | 通过/总数 | 失败 | 退出码 | 耗时(s) | 失败条款 |
|---|---|---|---|---|---|---|
| app-a | reference 候选 | 29/29 | 0 | 0 | 59.6 | — |
| app-b | equivalent 候选 | 29/29 | 0 | 0 | 58.1 | — |
| app-c | initial 候选 | 2/29 | 27 | 1 | 59.7 | 除 C27、C28 外全部 |
| app-d | mutant 候选 | 24/29 | 5 | 1 | 71.1 | C03 C04 C05 C21 C26 |
| app-e | mutant 候选 | 25/29 | 4 | 1 | 76.7 | C07 C08 C09 C21 |
| app-f | mutant 候选 | 26/29 | 3 | 1 | 63.4 | C13 C18 C26 |
| app-g | mutant 候选 | 26/29 | 3 | 1 | 58.5 | C13 C18 C26 |

要点：
- **app-a 与 app-b 全通过**：证明不同正确实现（app-b 为不同的年报聚合实现）均能被同一 verifier 接受，无过度绑定单一实现。
- **app-c 仅通过 C27（migrate 幂等）与 C28（错误结构）**：其行为等同未实现新规则的初始版（taxa 仅 10 个无 parentCode、无 effortStatus、raw.csv 仅 10 列、无 /api/annual 与 /annual、reset 为 24/96），其余 27 条全部失败——不完整实现不通过。
- **四个 mutant 各自在对应断言上失败，其余条款仍通过**：说明失败定位精确、不连坐。

各 mutant 实测根因（黑盒探测确认）：
- **app-d（写入/提交不做强度校验）**：PATCH protocol=walking 返回 200（effortStatus=incomplete）；PATCH traveling→stationary 不清 distanceMeters 仍 200；POST 缺 duration 草稿 201；提交缺 duration 草稿返回 200 submitted+legacy-incomplete；种子 #4 直接提交 200 而非 422 EFFORT_INVALID。缺 422 EFFORT_INVALID 与提交必填校验 → 失败 C03 C04 C05 C21 C26。
- **app-e（分类生效边界反了）**：任意日期（含 2026-10-30/31）加 TL-042 都报 422 TAXON_RETIRED，2026-10-31 加 TL-042A/B 返回 201（应 TAXON_NOT_EFFECTIVE）；但 /api/taxa?date 列表正确；种子 #28 改期 11-01 后提交仍报 TAXON_NOT_EFFECTIVE。→ 失败 C07 C08 C09 C21。
- **app-f（年报按观察行计数而非按物种取最高级）**：种子 2026 有效已提交 64 行，行级求和 {possible:6,probable:4,confirmed:4}，overall 物种数 12（把父码 TL-042 计入），oracle 应为 {speciesCount:11,possible:3,probable:2,confirmed:3,compositeRecords:12}；2025 物种数 9 对 8；迁移 v1 库 10 对 9。→ 失败 C13 C18 C26。
- **app-g（年报不实时重算，读陈旧缓存）**：全新种子 2026 与 oracle 一致，但新增并提交 TL-001 C2 后 raw.csv 与 oracle 已变为 {11,3,1,4,12}，/api/annual?year=2026 仍返回旧值 {11,3,2,3,12}；迁移库返回上一数据目录缓存值。→ 失败 C13 C18 C26。

## 4. 发现映射契约与验收标准

- **ORDER AC1（题面/workspace/参考解/verifier 齐全）**：7 个同构应用均可独立启动，仅靠 TASK.md 契约即可黑盒验收；未依赖题面未写明的接口细节（如列表非法日期 fields 接受 from 或 surveyDate 两种合理命名）。
- **ORDER AC2（环境独立启动、稳定复现）**：C24 重启后 JSON/CSV/清单完全一致；C17 连续请求逐字节一致；C29 两次 db:reset 幂等；临时 TL_DATA_DIR 隔离下 7 个 app 均稳定跑完。
- **ORDER AC3（verifier 由工程师独立设计复核，覆盖功能与回归，含正确性/性能/交互）**：29 条覆盖旧功能回归（C01 C02 C28 C29）、新功能（C03–C11 C14–C16）、正确性（C12 C13 独立 oracle）、性能（C18）、交互（C19–C23）、持久化（C24）、迁移（C25–C27）。性能实测：+300 已提交清单后，通过应用的年报 JSON/CSV 为 5–9ms、raw.csv 为 8–9ms，造数耗时 8.8–11.3s，总耗时均在 13.5s 以内（预算 15s）；C18 校验结果正确且确定性成立。
- **ORDER AC4（不完整实现与规避测试不通过；不同正确实现均通过）**：app-c（initial 候选）2/29 通过；四个 mutant 各在对应条款失败且其余通过；app-a 与 app-b 两种正确实现均 29/29 通过。
- **ORDER AC5（附来源与授权说明）**：不属本次黑盒复核范围，未读取相关文件；建议交付方按其流程单独核对 PROVENANCE/THIRD_PARTY 文件。

## 5. 契约覆盖说明（关键条款）

- 强度（C03–C05）：protocol 仅 stationary/traveling；duration 1–1440 整数；traveling 路程 1–100000 整数，stationary 禁止路程；草稿可缺项但提供值须合法；PATCH 合并校验并清 distanceMeters；提交必填，失败 422 EFFORT_INVALID 且 fields 含出错字段；状态语义 valid/legacy-incomplete/incomplete；旧提交原值保留。
- 分类（C06–C09）：12 个档案及 parentCode/effectiveFrom/retiredOn/isLeaf；/api/taxa?date 生效性；新增观察按 surveyDate 返回 TAXON_NOT_EFFECTIVE/TAXON_RETIRED/TAXON_UNKNOWN 且 fields=taxonCode；改期不自动改写，提交重验 fields=observations；历史保留 TL-042；种子 #28 改期 11-01 后可提交。
- 繁殖（C10–C11）：P1/P2→possible，R1/R2→probable，C1/C2→confirmed，null/空/省略→null；非法值 422 BAD_BREEDING_CODE fields=breedingCode；返回 breedingCode 与 breedingLevel。
- 年报与导出（C12–C17）：年份 2000–2100 整数否则 400 BAD_YEAR fields=year，空年全 0；overall 按物种去重取最高级，stations 固定 6 站升序，父码只计 compositeRecords；annual.csv 9 列、overall 行 + 6 站行、类型与文件名正确；raw.csv 14 列且旧 10 列值与列序不变、含草稿、按日期/清单/观察升序、RFC4180；连续请求逐字节一致。
- UI（C19–C23）：/surveys 旧筛选与行 data-*；/surveys/new 与 /:id 表单 testid、protocol 切换隐藏路程、改期刷新物种下拉；提交失败 form-error 显示错误码且保持草稿；/annual 年份查询、overall/stations/下载链接；/taxa/TL-042 未细分说明与子链；390px 无横向溢出。
- 迁移（C25–C27）：旧 v1 库就地升级保留 24/96/10/6；迁移后新规则可用且 raw 14 列；重复迁移幂等。

## 6. 局限与边界

- 本复核为黑盒验收，不审查被测源码质量、内部架构或安全性，不验证 ORDER AC5 的来源/授权文件。
- 性能条款以预算阈值判定（C18 默认 15000ms），未做跨机器基准校准；实测各 app 造数 8.8–11.3s 接近预算，建议交付环境留出余量。
- 被测应用角色为实测推断，不代表平台真实身份映射；报告不含被测应用绝对路径。
- 未覆盖：并发写入、超大数据量（>300 追加清单）、非 Edge 浏览器、真实网络部署。
- 复核 AI 无人类签核；按 ORDER 第 3 条要求，若需“工程师独立设计复核”的正式签核，需由人类工程师对本案与 verifier 进行确认。

## 7. 复现方式

在交付仓库根目录（已安装依赖、本机有 Edge 或设置 TL_BROWSER_EXECUTABLE）执行：

    node indep-review.mjs --app-dir <被测应用目录> --out review-results/app-a.json

可选参数：--only C01,C03（只跑指定条款，其余 skipped）；--skip-ui / --skip-performance / --skip-migration / --skip-restart；--perf-surveys 300；--perf-budget 15000；--port 4390。7 个 app 按 app-a…app-g 顺序各跑一次，汇总脚本生成 verifier-independent-results.json。单 app 全量约 58–77 秒（app-c 因多项立即失败约 60 秒）。