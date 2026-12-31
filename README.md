# 潮线鸟会 TIDELINE · 观测年报台需求变更题包

原创、离线可复现的 Next.js 全栈「需求变更」评测题：从一个可启动的旧版观测清单应用出发，实现四封业务来信（强度、分类生效日、繁殖证据、年报与导出）。组织、站点、鸟种、观察员与全部观察均为**虚构/合成**数据。

## 目录

```text
TASK.md                    任务说明与完整 HTTP/CSV/UI 契约
CHANGES/01-04.md           四封带日期与反例的变更来信
rubric.md                  验收标准与评分口径
initial/                   初始 workspace（旧版应用，带旧数据与缺陷）
reference/                 参考解（完整实现）
variants/alt/              另一正确实现（SQLite 视图 + CTE 聚合年报）
controls/                  4 个不完整/规避实现对照
verifier/                  黑盒自动测试（HTTP/CSV/UI/重启/迁移）+ rubric + manifest
evidence/                  真实运行的 JSON 报告与截图
PROVENANCE.md / .csv       来源、生成方式、许可与 SHA-256 清单
THIRD_PARTY.md             第三方依赖与许可证
THIRD_PARTY_LICENSES/      直接依赖的许可证原文
```

## 环境与安装

- Node.js 22+（内置 `node:sqlite`；ExperimentalWarning 属预期）、pnpm 11、Git。
- 运行应用需要 `pnpm install --frozen-lockfile`（每个应用目录各自带锁文件）。
- verifier 根目录需要 `pnpm install` 安装 `playwright-core`。playwright-core 不附带浏览器；UI 套件需要本机 Edge/Chrome，或用环境变量 `TL_BROWSER_EXECUTABLE` 指定 Chromium 内核浏览器。其他套件不依赖浏览器。
- 没有外部服务、数据库服务、账号或 API 密钥；数据落在 `$TL_DATA_DIR/tideline.db`（默认各自应用目录的 `data/tideline.db`）。

## 最快路径

```text
pnpm install
pnpm --dir reference install --frozen-lockfile
pnpm --dir reference db:reset
pnpm --dir reference build
node verifier/run.mjs --app-dir reference --out evidence/reference.json
```

`run.mjs` 会清空一个临时数据目录、执行 `pnpm db:reset`、构建（`--skip-build` 可跳过）、在随机端口启动应用、依次运行 12 个套件并清理进程。常用参数：

```text
--app-dir <目录>        被测工程（相对仓库根；默认 reference）
--out <文件>            写出 JSON 报告
--suites a,b            只跑指定套件
--skip-ui               跳过 UI 套件
--skip-performance      跳过规模套件
--skip-migration        跳过旧库迁移套件
--skip-build            复用已有 .next
--skip-reset            不重置数据库
--shots-dir <目录>      保存 UI 截图
--initial-dir <目录>    迁移套件的 v1 工程（默认 initial）
```

## 实测结果（evidence/）

| 对象 | 命令 | 结果 | 证据 |
| --- | --- | --- | --- |
| reference | `node verifier/run.mjs --app-dir reference` | 54/54 通过，退出码 0 | `evidence/reference.json` |
| variants/alt | `node verifier/run.mjs --app-dir variants/alt` | 54/54 通过，退出码 0 | `evidence/alt.json` |
| initial（旧功能回归） | `node verifier/run.mjs --app-dir initial --suites smoke,baseline` | 11/11 通过，退出码 0 | `evidence/initial-baseline.json` |
| initial（全量） | `node verifier/run.mjs --app-dir initial` | 15/54 通过，39 项新规则断言失败，退出码 1（预期） | `evidence/initial-full.json` |
| controls/control-browser-only | 同上全量 | 49/54，5 项失败（强度服务端校验缺失） | `evidence/control-browser-only.json` |
| controls/control-created-at | 同上全量 | 48/54，6 项失败（按创建时间断代） | `evidence/control-created-at.json` |
| controls/control-annual-parent | 同上全量 | 45/54，9 项失败（父码计种、繁殖重复累计） | `evidence/control-annual-parent.json` |
| controls/control-hardcoded-annual | 同上全量 | 47/54，7 项失败（按种子硬编码年报） | `evidence/control-hardcoded-annual.json` |

各控制失败的具体 test id 见对应 JSON 与 `verifier/rubric.md`。截图：`evidence/screenshots/ui-survey-submitted.png`、`evidence/screenshots/ui-annual-2026.png`。

干净副本复验记录见 `evidence/clean-run.log` 与 `evidence/clean-reference.json`。

## 独立设计复核（v2 返修）

按 `TASK.md` 与 `CHANGES/01-04` 的契约条文，另设一份不依赖参考解实现的独立复核入口 `verifier/review.mjs`（报告 schema `tideline-independent-review/1`，共 31 条条款 C01–C31）。它自带 CSV 解析、HTTP 客户端、服务生命周期与从 `raw.csv` 重算年报的 oracle，只经接口、CSV 与 390px 真实页面观察被测应用；迁移条款仅调用公开的 `db:reset` / `db:migrate` 命令。复核说明见 `verifier/REVIEW.md`，机器可读清单见 `verifier/review-manifest.json`，验收口径增补见 `verifier/rubric.md` 的「独立设计复核（v2 返修）」章节。

```text
node verifier/review.mjs --app-dir reference --out evidence/v2-review-reference.json
node verifier/review.mjs --app-dir variants/alt --out evidence/v2-review-alt.json
node verifier/review.mjs --app-dir reference --only C19,C24,C29
```

本轮在 `package` 与干净副本 `clean` 上重新实跑：官方 12 套件 54 用例结果与上表一致（`evidence/v2-package-*.json`、`evidence/v2-clean-*.json`）；独立复核 `reference` 31/31、`variants/alt` 31/31，退出码均为 0（`evidence/v2-review-reference.json`、`evidence/v2-review-alt.json`）。复核发现并补齐了原 54 用例的 6 处覆盖缺口（迁移二次幂等、`raw.csv` 升序、清单列表降序、年报顶层键精确集合、非法 id/未知 URL 404、390px 年报横向溢出），详见 `verifier/REVIEW.md` 第 4 节。复核主体为 AI 复核代理（`executedBy=ai-review-agent`、`humanSignOff=false`），未取得人类签核，不含任何签名或个人信息；旧 `evidence/*.json` 与既有 54 用例均保持原样，原始自测保留。

## 题包结构说明

- `initial/`：6 站点、10 分类、24 清单、96 观察（4 草稿 / 20 已提交；其中 5 张已提交强度不合规）。`db:reset` 只建基础 schema 与基础种子。
- `reference/`：在 v1 库上通过 `db/002-change-columns.sql`、`db/003-taxon-split.sql` 迁移，种子追加 6 清单/18 观察，共 30/114；包含 2 张沿用父码的历史提交与 1 张跨期草稿。
- `variants/alt/`：在参考结构上新增 `db/004-annual-views.sql`，把年报聚合完全放入 SQLite 视图与 CTE；接口、CSV、UI 契约与参考解一致。
- `controls/`：从参考解复制后各改一处：仅前端挡强度（服务端放行）；按 `created_at` 而非 `surveyDate` 断代；年报把父码计为叶种并按观察行累计繁殖等级；年报对 2025/2026 返回硬编码种子数字、其余年份全零。
- `controls/` 与 `variants/alt/` 同样各自带锁文件，可独立安装与启动。

## 数据与授权

题面、变更信、种子、代码、SVG/截图与证据均为本次原创；不包含真实观鸟数据、真实组织/个人信息、有效凭证或无权交付的第三方内容。内容与数据采用 CC BY 4.0，代码采用 MIT；均明确允许 AI 训练、评测、改写、衍生与再分发。第三方直接依赖为 Next.js、React、React DOM、TypeScript、@types/*、playwright-core，详见 `THIRD_PARTY.md` 与 `THIRD_PARTY_LICENSES/`。

## 已知边界

- 规模套件用 80 张清单 × 4 条观察检验年报结果与宽松时延上界（15000ms），不提供毫秒级硬门槛，也没有对内部 SQL 次数做插桩；这是对提案中「查询次数」表述的简化，详见 `verifier/rubric.md`。
- UI 套件依赖本机 Chromium 内核浏览器；无浏览器时可 `--skip-ui`，其余套件仍完整运行，但报告中会明确显示未运行 UI 套件。
- 独立人工复核签名不包含在仓库中；`evidence/*.json` 为机器实测报告，不能替代人工签核。

## 独立复核（v3）

盲测独立复核代理在干净房间重设计 29 条款复核器 `verifier/independent/indep-review.mjs`：app-a/b 29/29、app-c 2/29、app-d 24/29、app-e 25/29、app-f/g 26/29，见 `evidence/independent/`；未取得人类签核。
