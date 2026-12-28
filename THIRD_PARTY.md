# 第三方依赖与许可证

题包中的应用与 verifier 只使用公开发布的 npm 包；它们不被改写为题目素材，也没有把第三方源码复制进本仓库。直接依赖的许可证原文放在 `THIRD_PARTY_LICENSES/`，版本在各自 `pnpm-lock.yaml` 中锁定。

| 包 | 版本 | 用途 | 许可证 | 许可文本 |
| --- | --- | --- | --- | --- |
| next | 15.5.4 | App Router 框架（应用运行时） | MIT | `THIRD_PARTY_LICENSES/next-license.md` |
| react | 19.1.0 | UI 运行时 | MIT | `THIRD_PARTY_LICENSES/react-LICENSE.txt` |
| react-dom | 19.1.0 | UI 运行时 | MIT | `THIRD_PARTY_LICENSES/react-dom-LICENSE.txt` |
| typescript | 5.9.3 | 类型检查与构建 | Apache-2.0 | `THIRD_PARTY_LICENSES/typescript-LICENSE.txt` |
| @types/node | 22.20.8 | TypeScript 类型声明 | MIT | `THIRD_PARTY_LICENSES/types-node-LICENSE.txt` |
| @types/react | 19.3.4 | TypeScript 类型声明 | MIT | `THIRD_PARTY_LICENSES/types-react-LICENSE.txt` |
| @types/react-dom | 19.3.0 | TypeScript 类型声明 | MIT | `THIRD_PARTY_LICENSES/types-react-dom-LICENSE.txt` |
| playwright-core | 1.66.1 | verifier 驱动本机浏览器（不附浏览器二进制） | Apache-2.0 | `THIRD_PARTY_LICENSES/playwright-core-LICENSE.txt` |

间接依赖（例如 Next.js 的构建与运行时依赖）不逐一复制许可文本，其版本与完整性哈希见各应用目录的 `pnpm-lock.yaml` 与根目录 `pnpm-lock.yaml`；安装后可查看对应包的 `LICENSE` 文件。它们仅在安装阶段从 npm registry 拉取，不随题包源码分发。

应用运行时使用的 `node:sqlite` 是 Node.js 自带模块，随 Node.js 发行版分发（Node.js 采用 MIT 许可证），本仓库不单独复制 Node.js 的许可文本。

本仓库自有的题目内容与代码：内容/数据 `LICENSE-CONTENT`（CC BY 4.0），代码 `LICENSE`（MIT）。
