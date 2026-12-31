# rubric · 验收与评分口径

本文件面向验收人与题目购买方，说明五条验收标准（AC）如何被题包产物覆盖、如何独立复核、以及评分建议。AC 原文来自订单 `acceptance_criteria`，未改写。

## AC × 产物 × 证据

| AC | 原文要点 | 产物 | 证据 / 复核入口 |
| --- | --- | --- | --- |
| AC1 | 完整「Next.js 全栈·需求变更」题：任务说明、初始 workspace、参考解、verifier 齐全 | `TASK.md`；`CHANGES/01-04.md`；`initial/`；`reference/`；`variants/alt/`；`verifier/`；`rubric.md`；`verifier/rubric.md`；`README.md` | `node verifier/manifest.mjs` 检查入口、种子计数、四封变更号、证据摘要与哈希；`evidence/reference.json`、`evidence/alt.json` |
| AC2 | 环境能独立启动并稳定复现 | 每个应用目录的 `package.json`、`pnpm-lock.yaml`、`pnpm-workspace.yaml`、`scripts/reset-db.mjs`、`scripts/migrate.mjs`；种子完全确定；无外部服务/密钥 | `pnpm install --frozen-lockfile`、`pnpm db:reset`、`pnpm typecheck`、`pnpm build`、`pnpm start`；`node verifier/run.mjs --app-dir reference`（54/54）；`evidence/clean-run.log`、`evidence/clean-reference.json`；persistence 套件重启后数据与年报不变；migration 套件从 `initial/` 的 v1 库就地升级 |
| AC3 | verifier 由工程师独立设计复核，覆盖功能与回归、正确性检查，适用时含性能/交互 | `verifier/` 12 个套件、54 个用例；`verifier/lib/oracle.mjs` 独立聚合；`verifier/rubric.md` | 功能：effort/taxon/breeding/annual/csv/ui；回归：smoke/baseline；正确性：独立 oracle 从 `raw.csv` 重算并逐格对账 + 种子精确值；交互：Playwright 键盘流程与窄屏、错误提示、年报页、物种页；性能：80 清单×4 观察规模正确性 + 宽松上界；持久化与迁移。`evidence/reference.json`、`evidence/alt.json`（不同实现均通过）；另有独立复核代理在干净房间盲测重设计 29 条款复核器，7 个被测工程实跑结果见 `evidence/independent/` |
| AC4 | 不完整实现与规避测试不通过；不同正确实现均通过 | `variants/alt/`（SQLite 视图 + CTE）；`controls/` 四个不完整/规避实现 | alt 54/54（`evidence/alt.json`）；四个控制分别失败 5/6/9/7 项（JSON 见 `evidence/control-*.json`）；初始旧版基线 11/11、全量 15/54（`evidence/initial-*.json`）。逐项失败 test id 见 `verifier/rubric.md` |
| AC5 | 附来源与授权说明 | `PROVENANCE.md`、`PROVENANCE.csv`、`THIRD_PARTY.md`、`THIRD_PARTY_LICENSES/`、`LICENSE`、`LICENSE-CONTENT` | 全部为原创虚构与确定性合成数据；内容/数据 CC BY 4.0、代码 MIT，均明确允许 AI 训练、评测、改写、衍生、再分发；`PROVENANCE.csv` 逐文件来源/生成法/许可/SHA-256；`node verifier/manifest.mjs` 校验哈希 |

## 评分建议（100 分）

| 维度 | 分值 | 通过标准 |
| --- | --- | --- |
| 任务与契约完整（AC1） | 15 | `TASK.md` + 四封变更信给出可执行的 HTTP/CSV/UI 契约与反例；manifest 通过 |
| 初始 workspace 可启动、旧功能成立（AC1/AC2） | 15 | `initial` 的 smoke+baseline 11/11；旧数据 24/96；全量运行能明确失败在新规则 |
| 参考解与异解（AC2/AC4） | 20 | reference 与 alt 各 54/54；两者均真实构建、启动、通过持久化/迁移/性能/交互 |
| verifier 独立性与判别力（AC3/AC4） | 25 | 黑盒驱动、不读内表；独立 oracle；四个控制全部被对应断言判败；旧版降级/回归可见 |
| 来源与授权（AC5） | 15 | 原创声明、双许可、依赖许可原文、逐文件哈希可复核、无真实数据/凭证/隐私 |
| 复现与文档（AC2） | 10 | 干净副本命令、退出码、安装/构建/测试日志、已知边界如实记录 |

判定线：AC1–AC5 全部满足且 reference/alt 全绿、controls 全红、manifest 通过，记通过。任何一项未达（例如人工独立复核未签、干净副本失败）应在交付复核记录中列为待办/缺口，不能用「已覆盖」代替。

## 验收命令清单

```text
pnpm install
pnpm --dir reference install --frozen-lockfile
pnpm --dir reference db:reset
pnpm --dir reference typecheck
pnpm --dir reference build
node verifier/run.mjs --app-dir reference --out evidence/reference.json
pnpm --dir variants/alt install --frozen-lockfile
node verifier/run.mjs --app-dir variants/alt --out evidence/alt.json
node verifier/run.mjs --app-dir initial --suites smoke,baseline --out evidence/initial-baseline.json
node verifier/run.mjs --app-dir initial --out evidence/initial-full.json
node verifier/run.mjs --app-dir controls/control-browser-only --out evidence/control-browser-only.json
node verifier/run.mjs --app-dir controls/control-created-at --out evidence/control-created-at.json
node verifier/run.mjs --app-dir controls/control-annual-parent --out evidence/control-annual-parent.json
node verifier/run.mjs --app-dir controls/control-hardcoded-annual --out evidence/control-hardcoded-annual.json
node verifier/manifest.mjs
```

预期：reference 与 alt 的 `summary.exitCode=0`、`passed=total=54`；initial 基线 `exitCode=0`、全量 `failed>0`；四个 control 的 `exitCode=1` 且失败 test id 至少包含 `verifier/rubric.md` 列出的关键断言；manifest 退出码 0。

## 口径边界

- 0/1 计分按套件+关键断言：`effect`（服务端强度）、`taxon`（生效日按巡护日期）、`breeding`（最高等级互斥）、`annual`（叶种/复合/繁殖/CSV）、`csv`（旧列保留）、`ui`（交互与错误展示）、`persistence`、`performance`、`migration` 均为必须通过的核心业务断言。
- 性能不设毫秒级门槛；规模套件只要求结果正确且单次年报请求在宽松上限内。
- 交互只验证关键路径（键盘筛选、建单、改期、录观察、提交、错误提示、年报、物种页、窄屏无横向溢出），不替代人工可用性评审。
- 人工独立复核签名不在机器证据内；交付方应如实标注待人工复核状态。
