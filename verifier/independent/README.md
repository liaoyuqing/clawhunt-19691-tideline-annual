# 独立复核入口（verifier/independent）

盲测独立复核代理的原始产物：只依据契约原文（ORDER/TASK/CHANGES）与 7 个匿名被测工程 app-a…app-g，重新设计自包含黑盒复核器 `indep-review.mjs`（29 条款 C01–C29）并实跑。

## 来源与独立性
- 复核主体：独立复核 AI 代理（`reviewer=independent-review-agent`，`humanSignOff=false`），非人类工程师、未取得人类签核；不补造签名或个人信息。
- 只读 HTTP/CSV/390px 页面与公开 `scripts/reset-db.mjs`、`scripts/migrate.mjs`；不读 SQLite、不 import 被测代码；预期值只从契约推导，独立 oracle 由 `raw.csv` 重算年报逐格对账。

## 怎么跑（仓库根目录）
```text
pnpm install
$env:TL_PLAYWRIGHT_PATH = (Resolve-Path package.json)
$env:TL_BROWSER_EXECUTABLE = "<本机 Edge/Chrome>"
node verifier/independent/indep-review.mjs --app-dir reference --out tmp-indep-reference.json
node verifier/independent/indep-review.mjs --app-dir variants/alt --out tmp-indep-alt.json
```
可选项：`--only`、`--skip-ui`、`--skip-performance`、`--skip-migration`、`--skip-restart`、`--perf-budget`。单 app 约 60–80 秒。

## 结果摘要（见 evidence/independent/）
| 被测 | 通过/总数 | 失败条款 | 退出码 |
|---|---|---|---|
| app-a（reference 候选） | 29/29 | — | 0 |
| app-b（equivalent 候选） | 29/29 | — | 0 |
| app-c（initial 候选） | 2/29 | 除 C27、C28 外全部 | 1 |
| app-d（mutant 候选） | 24/29 | C03 C04 C05 C21 C26 | 1 |
| app-e（mutant 候选） | 25/29 | C07 C08 C09 C21 | 1 |
| app-f（mutant 候选） | 26/29 | C13 C18 C26 | 1 |
| app-g（mutant 候选） | 26/29 | C13 C18 C26 | 1 |

角色为黑盒实测推断，非身份对照表。

## 与 verifier/review.mjs（v2 自评复核）的关系
- `verifier/review.mjs`：交付方复核代理写的 31 条款 C01–C31（`executedBy=ai-review-agent`），补齐旧 54 用例覆盖缺口；
- `indep-review.mjs`：独立代理干净房间盲测重设计的 29 条款，与交付 verifier 无共享代码或预期值；两套并行保留，旧 54 用例与旧 evidence 原样不动。
