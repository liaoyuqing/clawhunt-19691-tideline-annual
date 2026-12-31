# HANDOFF — Clawhunt 19691 独立 verifier 设计复核

> 入库说明：本文件由独立复核代理交回后并入交付仓库，原文中的本机绝对路径已改写为仓库内相对路径；其余内容保持原意。

## 1. 交付物清单（仓库内相对路径）

- 独立 verifier：`verifier/independent/indep-review.mjs`（88,779 字节，Node ESM 自包含，29 条条款 C01–C29）
- 逐 app 结果（7 个）：`evidence/independent/app-a.json` … `app-g.json`
- 汇总结果：`evidence/independent/verifier-independent-results.json`
- 复核报告：`verifier/independent/INDEPENDENT-REVIEW.md`（中文约 5,920 字符）
- 运行日志：未并入仓库（属调试产物）；最终一轮由同一 verifier 同一轮顺序执行 7 个 app。
- 辅助脚本（run-all / aggregate-results / dump / probe）与临时探测目录：属复核过程调试产物，未并入交付仓库。

## 2. 环境

- OS：Windows；Node.js v22.22.2；pnpm 11.28.5；Git 2.54.0.windows.1
- 浏览器：Microsoft Edge（Chromium 内核），默认路径见脚本内 `BROWSER_EXE`，可用 env `TL_BROWSER_EXECUTABLE` 覆盖
- playwright-core：用 `createRequire` 从 `TL_PLAYWRIGHT_PATH` 指向的 `package.json` 解析（默认值 `path.join(__dirname, '..', 'input', 'package.json')` 为独立复核房间的输入目录）；并入仓库后在仓库根目录设 `TL_PLAYWRIGHT_PATH` 指向仓库根 `package.json`（根 `node_modules` 已装 playwright-core）
- 被测应用：命令行 `--app-dir <被测应用目录>` 传入；独立复核时 7 个匿名工程为 app-a … app-g，每个 app 使用独立临时 `TL_DATA_DIR`（系统临时目录下）与随机端口；脚本结束 `taskkill /T /F` 进程树。

## 3. 耗时

- 最终一轮（同一 verifier 同一轮顺序执行 7 个 app，总墙钟约 7 分 26 秒）：
  - app-a 59.6s（29/29，exit 0）
  - app-b 58.1s（29/29，exit 0）
  - app-c 59.7s（2/29，exit 1）
  - app-d 71.1s（24/29，exit 1）
  - app-e 76.7s（25/29，exit 1）
  - app-f 63.4s（26/29，exit 1）
  - app-g 58.5s（26/29，exit 1）
- 总开发与复核耗时：约 1 小时 10 分钟，含 verifier 编写调试、7 app 三轮运行、mutant 根因黑盒探测、文档编写。

## 4. 结论

- 独立 verifier 29 条条款仅依据 ORDER.md / TASK.md / CHANGES/01-04 推导，黑盒驱动（HTTP/CSV/页面/公开 scripts），不读 SQLite、不 import 被测代码、不读既有 verifier 或评审材料。
- 两个不同正确实现（app-a reference 候选、app-b equivalent 候选）均 29/29 通过；initial 候选 app-c 仅 2/29 通过（仅 C27 迁移幂等、C28 错误结构）；四个 mutant 候选各在对应断言上精确失败（app-d 强度校验 C03/C04/C05/C21/C26；app-e 分类生效边界 C07/C08/C09/C21；app-f 年报按行计数 C13/C18/C26；app-g 年报陈旧缓存 C13/C18/C26），其余条款均通过。
- 满足 ORDER 验收标准第 3、4 条（覆盖功能与回归、含正确性/性能/交互；不完整实现与规避不通过、不同正确实现均通过）。
- 局限：复核主体为 AI 代理，humanSignOff=false，未取得人类工程师签核；ORDER AC5（来源与授权文件）不在本次只读范围内，未核验；性能预算 15000ms 下造数耗时 8.8–11.3s，余量较小。

## 5. 并入交付仓库后的说明

1. `indep-review.mjs` 保留原文件头部注释与 29 条条款目录，未做压缩改写。
2. 依赖路径：脚本默认从 `path.join(__dirname, '..', 'input', 'package.json')` 解析 playwright-core；并入仓库后运行前设 env `TL_PLAYWRIGHT_PATH` 指向仓库根 `package.json`（或修改 `PW_PATH` 默认值）。
3. 浏览器：保留 env `TL_BROWSER_EXECUTABLE` 覆盖；Windows 默认 Edge 路径适用于本机，跨平台/CI 需显式设置。
4. 运行方式（仓库根目录）：
   `node verifier/independent/indep-review.mjs --app-dir reference --out /tmp/indep-reference.json`
   7 个 app 顺序执行后汇总为 `evidence/independent/verifier-independent-results.json`；结果文件记录 schema=`tideline-independent-review/1`、reviewer=`independent-review-agent`、humanSignOff=false 与每 app 推断角色。
5. 报告 `INDEPENDENT-REVIEW.md` 可作为“独立设计复核”说明附件；如交付需人类工程师签核，请由人类工程师复核 indep-review.mjs 与结果后补充签核记录。
6. 调试产物（临时探测目录、逐 app 运行日志、dump 脚本）未并入交付仓库。
