# 来源与授权说明

## 来源

- 本题由本次交付作者原创设计并编写：虚构组织「潮线鸟会 TIDELINE」、6 个虚构站点（S01–S06）、12 个虚构分类档案（TL-001–TL-009、TL-042 复合群、TL-042A/B）、虚构观察员名称、24 张基础清单与 96 条基础观察（参考解另追加 6 张清单 / 18 条观察）、四封变更来信、任务说明、verifier 与全部对照实现。
- 没有使用真实观鸟数据库、真实地名/组织、真实人名、真实照片、地图、录音或任何个人数据；没有从其他题包、博客或开源项目复制题目内容或代码。
- 种子数据由 `db/seed-base.mjs` 与 `db/seed-extra.mjs` 中的确定性数组/公式生成；不依赖当前时间、随机数、外部网络或环境特定输入。种子里的自由文本强度值（如「定点计数」「样线行走」）是为覆盖旧数据缺陷而设计的合成脏数据。
- 应用代码（Next.js App Router + React + TypeScript + 内置 SQLite）、verifier、oracle、controls 与 variants 均为本次原创编写；Next.js/React/TypeScript/playwright-core 等仅作为未改写的依赖使用。
- 没有真实客户委托、公开往绩或第三方数据授权声明；`README.md` 中的实测数字全部来自本仓库 `evidence/` 中保存的命令输出。

## 授权

- **题目内容与数据**（TASK.md、CHANGES/、rubric.md、README.md、种子、证据与文档）：CC BY 4.0，见 `LICENSE-CONTENT`。明确允许复制、再分发、AI 模型训练/评测、改写、衍生与商业使用（需署名并保留许可声明）。
- **代码**（initial/、reference/、variants/、controls/、verifier/、scripts/ 中的程序代码）：MIT，见 `LICENSE`。允许使用、复制、修改、合并、发布、分发、再许可与销售。
- **第三方依赖**：各自许可证见 `THIRD_PARTY.md` 与 `THIRD_PARTY_LICENSES/`；不纳入上述自有许可。
- 署名建议：`TIDELINE benchmark authors, 2026`；许可链接：`LICENSE` 与 `LICENSE-CONTENT` 所在仓库。

## 逐文件清单

`PROVENANCE.csv` 由 `node scripts/provenance.mjs` 生成，列出仓库内除构建产物、依赖目录、数据库文件与该 CSV 自身之外的全部文件：相对路径、类别、来源、生成方式、许可、是否可改写、SHA-256。`node verifier/manifest.mjs` 会重新计算并核对哈希。

列说明：

- `path`：仓库相对路径（使用 `/`）；
- `kind`：`code` / `data` / `docs` / `evidence` / `third_party_license`；
- `source`：`original` / `dependency-license`；
- `generation`：`handwritten` / `deterministic-seed` / `generated-by-verifier` / `copied-from-installed-package`；
- `license`：`MIT` / `CC-BY-4.0` / `SEE-LICENSE-FILE`；
- `modifiable`：`yes`（除第三方许可原文与快照证据外均可按许可改写）；
- `sha256`：文件内容 SHA-256。

## 取证与复核

- `evidence/*.json` 是 `verifier/run.mjs` 的真实输出（含每个用例的 expected/actual/status 与总体退出码）；截图由 Playwright 在 UI 套件运行时生成。
- `evidence/clean-run.log` 是在剔除 `node_modules/`、`.next/`、`data/` 后的干净副本上重新安装、类型检查、构建并运行参考解验证的终端记录；`evidence/clean-reference.json` 对应那次运行的 JSON 报告。
- 证据文件属于快照；若重跑验证，哈希会更新，需重新运行 `node scripts/provenance.mjs`。

## 合规声明

仓库中不含平台密钥、GitHub 令牌、`Authorization` 头、真实账号/邮箱/手机号、真实生产数据、地图/照片/录音等第三方素材。示例中的「观察员」均为虚构小组名称。
