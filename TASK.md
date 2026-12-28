# 任务说明 · 潮线鸟会 TIDELINE 观测清单与年报台（需求变更）

## 背景

「潮线鸟会 TIDELINE」是一个**虚构**观鸟组织；本仓库中的站点、鸟种、观察员、清单和观察记录全部为原创合成数据。组织正在维护一套 Next.js 全栈「观测清单与年报台」，旧版位于 `initial/`，已具备：

- 站点与虚构物种档案（`/taxa`、`/taxa/[code]`，`GET /api/taxa`、`GET /api/taxa/[code]`）；
- 巡护清单列表、按站点/状态/日期筛选（`/surveys`、`GET /api/surveys`）；
- 新建草稿、修改草稿（`POST /api/surveys`、`PATCH /api/surveys/:id`）；
- 草稿的观察增删（`POST /api/surveys/:id/observations`、`DELETE /api/surveys/:id/observations/:obsId`）；
- 提交与锁定（`POST /api/surveys/:id/submit`、`GET /api/surveys/:id`）；
- 原始观察导出（`GET /api/export/raw.csv`）。

旧版对强度字段（`protocol`、`durationMinutes`、`distanceMeters`）没有规则：`protocol` 可以自由填写，用时/路程可以是任意整数或空。旧库中因此存在空值、自由文本与越界数字。旧版也没有分类生效日、繁殖证据和年报。

## 你的任务

以 `initial/` 为起点（可复制到任意工作目录），实现 `CHANGES/` 下四封变更信：

1. `CHANGES/01-effort.md`：观测强度校验与旧提交标记 `legacy-incomplete`；
2. `CHANGES/02-taxonomy.md`：`TL-042` 自 `2026-11-01` 起拆分为 `TL-042A` / `TL-042B`，按**巡护日期**判断可用码，历史数据不自动改写；
3. `CHANGES/03-breeding.md`：观察可选繁殖证据码 `P1/P2/R1/R2/C1/C2`，年报按最高等级互斥统计；
4. `CHANGES/04-annual.md`：新增年报 JSON 与年度 CSV，追加原始导出字段并保留旧列与旧行。

必须保留旧版全部功能与既有数据；`db:migrate` 要能在旧版数据库上就地升级（24 张清单、96 条观察一行不丢），并保持幂等。完成后，你的工程要能通过 `verifier/` 的黑盒验收（HTTP、CSV、页面交互、重启持久化、旧库迁移）。

## 运行环境与命令

- Node.js 22 及以上（使用内置 `node:sqlite`；启动时出现 ExperimentalWarning 属预期）；pnpm 11；Git。
- 应用不依赖任何外部服务、账号或密钥；数据落在 `$TL_DATA_DIR/tideline.db`，未设置时用应用目录下的 `data/tideline.db`。
- 每个应用目录自带 `package.json`、`pnpm-lock.yaml`、`pnpm-workspace.yaml`。

```text
pnpm install --frozen-lockfile
pnpm db:reset          # 删除并重建数据库：执行迁移并写入合成种子
pnpm db:migrate        # 就地升级旧库（从 initial/db/001-base.sql 生成的 v1 库开始测试）
pnpm typecheck
pnpm build
pnpm start             # 默认 3000 端口，需要别的端口时用 pnpm exec next start -p <端口>
```

根目录另装 verifier 的 `playwright-core`（不下载浏览器）；UI 套件需要本机已有 Edge/Chrome，或通过环境变量 `TL_BROWSER_EXECUTABLE` 指定 Chromium 内核浏览器路径。

```text
pnpm install
node verifier/run.mjs --app-dir reference --out evidence/reference.json
node verifier/run.mjs --app-dir variants/alt --out evidence/alt.json
node verifier/run.mjs --app-dir initial --suites smoke,baseline
node verifier/manifest.mjs
```

`--skip-ui`、`--skip-performance`、`--skip-migration` 可跳过对应套件；`--skip-build` 复用已有构建；`--suites a,b` 只跑指定套件；`--out` 写 JSON 报告。

## 接口契约

### 通用

- 请求/响应使用 JSON（CSV 端点除外）。错误统一为 `{"error":{"code":"...","message":"...","fields":["..."]}}`，`fields` 始终是字符串数组且包含导致错误的字段名。
- 校验类错误返回 422；年份参数错误返回 400 `BAD_YEAR`；资源不存在返回 404 `NOT_FOUND`；已提交清单的修改返回 409 `SURVEY_LOCKED`；不存在的 URL 或非法 id 返回 404。
- 日期一律 `YYYY-MM-DD` 且必须是真实日期（如 `2026-02-30` 不合法）。业务日期是清单的 `surveyDate`，不是录入时间或服务器当前时间。
- 清单列表按 `surveyDate` 降序、`id` 降序返回；支持 `station`、`status`、`from`、`to` 查询参数，非法 `status`/日期返回 422 `VALIDATION_ERROR`。
- 已提交清单不可再改字段、增删观察或重复提交。

### 观测强度（变更 01）

- `protocol` 只允许 `stationary` 或 `traveling`；`durationMinutes` 为 1–1440 的整数；`traveling` 的 `distanceMeters` 为 1–100000 的整数，`stationary` 必须省略或为 `null`。
- 草稿允许暂缺：`protocol`、`durationMinutes` 可为空；`traveling` 草稿可暂缺路程；`stationary` 禁止携带路程。但**提供了的值**必须合法，否则 422 `EFFORT_INVALID`，`fields` 至少包含 `protocol`、`durationMinutes`、`distanceMeters` 中出错的字段。
- `POST /api/surveys`、`PATCH /api/surveys/:id` 都按合并后的字段整体校验；`PATCH` 把 `traveling` 改为 `stationary` 时必须同时清空 `distanceMeters`。
- 提交时 `protocol`、`durationMinutes` 必填，`traveling` 还必须有合法路程；任何一项不满足返回 422 `EFFORT_INVALID` 并列出字段，清单保持草稿。
- 清单详情、列表项与年报都暴露 `effortStatus`：已提交且强度合规为 `valid`；已提交但缺项/越界为 `legacy-incomplete`；草稿缺项或非法为 `incomplete`。旧库中不合规的已提交记录保留 `protocol`、`durationMinutes`、`distanceMeters` 原值，标记为 `legacy-incomplete`，**不进入年报正式统计**。

### 分类修订（变更 02）

- 新增分类档案：`TL-042A 东岸潮线柳莺`、`TL-042B 西岸潮线柳莺`，`parentCode` 均为 `TL-042`，`effectiveFrom` 为 `2026-11-01`；`TL-042` 的 `retiredOn` 为 `2026-11-01`。其余 `TL-001`–`TL-009` 长期有效。
- 生效性：`date < effectiveFrom` 为尚未生效；`date >= retiredOn` 为已停用；否则有效。判断日期用清单的 `surveyDate`。
- `GET /api/taxa?date=<日期>` 只返回该日期有效的物种，并带 `isLeaf`（是否为叶种）。不带 `date` 返回全部 12 个分类（含 `parentCode`、`effectiveFrom`、`retiredOn`、`isLeaf`）；非法日期返回 422 `VALIDATION_ERROR`。
- 向草稿新增观察时按清单 `surveyDate` 校验，失败码：`TAXON_NOT_EFFECTIVE`（尚未生效）、`TAXON_RETIRED`（已停用，应在 `2026-11-01` 起使用子码）、`TAXON_UNKNOWN`（不存在的码）；均为 422，`fields` 含 `taxonCode`。
- 修改草稿日期不会自动改写已有观察；提交时按新的 `surveyDate` 整体重验所有观察，任一观察的码不可用则返回 422（`TAXON_NOT_EFFECTIVE` 或 `TAXON_RETIRED`），`fields` 含 `observations`，清单保持草稿。
- 历史提交与旧观察保持原码（例如 `2026-11-07` 的历史提交中仍可保留 `TL-042`），不得自动改写或删除。

### 繁殖证据（变更 03）

- 观察可带可选 `breedingCode`：`P1/P2` → `possible`（可能），`R1/R2` → `probable`（很可能），`C1/C2` → `confirmed`（已证实）；`null`/空字符串/省略表示未记录。其他非空值返回 422 `BAD_BREEDING_CODE`，`fields` 含 `breedingCode`。
- `GET /api/surveys/:id` 的观察、`POST .../observations` 的返回都包含 `breedingCode` 与 `breedingLevel`（`possible`/`probable`/`confirmed`/`null`）；原始导出保留原码。
- 年报对同一物种（同一统计范围内）只取最高繁殖等级：若同时有 `P1`、`R1`、`C1`，只计入「已证实」，不再计入低两级；无繁殖码的物种只计入物种数。

### 年报与导出（变更 04）

- `GET /api/annual?year=<四位年份>`：只纳入 `status=submitted`、强度按新规则有效、`surveyDate` 在该年的清单。年份须为 2000–2100 的整数，否则 400 `BAD_YEAR`（`fields` 含 `year`），缺失同样处理。
- 有效叶种 = 非复合群的分类码（`TL-001`–`TL-009`、`TL-042A`、`TL-042B`）；`TL-042` 是复合群父码，其观察行计入 `compositeRecords`（未细分复合记录），**不**计入物种数，也不计入繁殖分级。
- 全体与每个站点各给出一组互斥计数；站点列表固定包含 6 个站点并按编号升序。全体的物种数按物种去重，不是各站点之和。
- JSON 结构：

```json
{
  "year": 2026,
  "overall": {"speciesCount": 0, "possible": 0, "probable": 0, "confirmed": 0, "compositeRecords": 0},
  "stations": [
    {"stationCode": "S01", "stationName": "北堤盐沼", "speciesCount": 0, "possible": 0, "probable": 0, "confirmed": 0, "compositeRecords": 0}
  ]
}
```

- `GET /api/annual.csv?year=<年份>`：`text/csv; charset=utf-8`，`Content-Disposition` 含 `annual-<年份>.csv`。表头固定为 `year,scope,station_code,station_name,species_count,possible,probable,confirmed,composite_records`；先一行 `scope=overall`（站点两列为空），再按站点编号升序列出 6 行 `scope=station`。非法年份同样 400 `BAD_YEAR`。
- `GET /api/export/raw.csv`：一个观察一行（含草稿行），排序为巡护日期、清单 id、观察 id 升序；旧 10 列及列序不变：`survey_id,station_code,survey_date,status,observer,taxon_code,taxon_name,individuals,observation_note,survey_note`；只在末尾追加 `protocol,duration_minutes,distance_meters,breeding_code`。空值输出空字符串；含逗号、双引号、换行的字段用 RFC 4180 双引号转义。
- 年报每次请求实时重算；相同数据下连续请求的 JSON 与 CSV 文本必须完全一致。

### 页面与交互契约

页面需要保留旧版导航与页面，并新增 `/annual`。为便于自动化验收，相关元素带以下 `data-testid`：

- `/surveys`：筛选表单 `#filter-station`、`#filter-status`、`#filter-from`、`#filter-to`、`[data-testid=filter-submit]`；行 `[data-testid=survey-row]` 带 `data-station`、`data-status`、`data-survey-id`。
- `/surveys/new` 与 `/surveys/:id`：`survey-station`、`survey-date`、`protocol`（下拉）、`duration-minutes`、`distance-meters`（仅 `traveling` 时出现）、`survey-notes`、`save-survey` / `save-effort`、`form-error`；`/surveys/:id` 另有 `survey-status`、`effort-status`、`observation-taxon`、`observation-individuals`、`observation-breeding`（下拉）、`observation-note`、`add-observation`、`observation-row`（带 `data-taxon`、`data-breeding-code`）、`submit-survey`。
- 新建/编辑时：`protocol` 选择非 `traveling` 时不显示路程输入；修改 `surveyDate` 后，物种下拉选项应随该日期可用的分类更新（无需先保存）。
- 提交失败时在 `[data-testid=form-error]` 中显示错误码（如 `TAXON_RETIRED`、`EFFORT_INVALID`），清单保持草稿。
- `/annual`：`#annual-year`、`[data-testid=annual-submit]`、`[data-testid=annual-overall]`（带 `data-year`）、`[data-testid=annual-stations]`、6 个 `[data-testid=annual-station-row]`（带 `data-station`）、`[data-testid=annual-csv]` 与 `[data-testid=raw-csv]` 下载链接。
- `/taxa/TL-042` 页面显示复合群「未细分」说明与两个子种链接（`[data-testid=child-taxon-link]`）。
- 390px 宽度下页面可操作，不出现横向溢出（宽表格在自身容器内横向滚动）。

## 种子数据

- `initial/`：6 个站点、10 个分类（`TL-001`–`TL-009`、`TL-042`）、24 张清单、96 条观察；其中 4 张草稿、20 张已提交。已提交记录里有 5 张强度不合规（缺字段、自由文本、越界、`stationary` 却带路程），会被标记 `legacy-incomplete`。
- `reference/`、`variants/alt/` 与 `controls/*` 的 `db:reset` 在基础种子上再迁移并追加 6 张拆分后清单（18 条观察），共 30 张清单、114 条观察；其中保留 2 张使用旧复合码的历史提交、1 张跨生效日草稿。
- 种子完全确定，不含时间戳随机值；`db:reset` 会得到相同数据。

## 验收方式

`verifier/` 只通过 HTTP、CSV 与页面交互测试工程，不读取应用数据库表，也不导入参考解代码。参考解 `reference/` 与另一实现 `variants/alt/`（SQLite 视图 + CTE 聚合年报）均应 54/54 通过；`initial/` 的 `smoke`+`baseline` 11/11 通过、其余新规则套件失败；`controls/` 四个对照必须分别在对应断言上失败。详见 `rubric.md` 与 `verifier/rubric.md`。

## 合规与来源

本题全部内容为原创虚构与合成数据，授权与第三方依赖许可见 `PROVENANCE.md`、`PROVENANCE.csv`、`THIRD_PARTY.md` 与 `THIRD_PARTY_LICENSES/`。不得向工程加入真实生产数据、有效凭证、个人信息或无权交付的第三方内容。
