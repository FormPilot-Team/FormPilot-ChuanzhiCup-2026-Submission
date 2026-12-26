# 环境配置说明与依赖清单

FormPilot V1.3.0。开发和验证所用的机器：Windows 11，i7-14650HX，RTX 5060 8 GB。

## 需要准备什么

| 组件 | 版本 | 是否必需 | 用途 |
| --- | --- | --- | --- |
| Node.js | 24（22.18 以上可用） | 必需 | 构建网页，运行教练服务和 MCP 服务 |
| pnpm | 12.5.1 | 必需 | 按锁文件安装依赖 |
| Edge 或 Chrome | 近一年内的版本 | 必需 | 运行网页；需要 WebAssembly、WebGL 和摄像头权限 |
| 摄像头 | 普通 USB 或笔记本自带 | 训练和游戏需要 | 站在 2.5–3 米外，头到脚都在画面里 |
| Ollama | 0.40.13 | 可选 | 本机大模型运行环境 |
| Qwen3-4B 指令版 | `qwen3:4b-instruct-2507-q4_K_M`，约 2.5 GB | 可选 | 教练智能体组织语言；建议 8 GB 显存 |
| Python | 3.12 | 可选 | 只在重新训练模型、恢复影片或打包单文件程序时需要 |
| FFmpeg | 7 以上 | 可选 | 只在打包单文件程序时需要 |

不需要数据库，不需要注册账号，不需要任何 API 密钥。

## 端口

| 端口 | 谁在用 | 说明 |
| --- | --- | --- |
| 4175 | 网页（构建版预览、单文件程序） | `pnpm competition:preview` |
| 5173 | 网页（开发） | `pnpm dev` |
| 4324 | 教练服务 | 只监听 127.0.0.1，用 `COACH_PORT` 修改 |
| 11434 | Ollama | 用 `COACH_OLLAMA_PORT` 修改 |

## 环境变量

模板见根目录 [.env.example](../../.env.example)。不设任何变量也能运行。

| 变量 | 默认 | 写在哪里 | 作用 |
| --- | --- | --- | --- |
| `COACH_MODEL_ORDER` | `local` | `apps/platform/.env.coach.local` | `local` 只用本机模型；`cloud,local` 云端优先，失败时本机接上；`cloud` 只用云端 |
| `COACH_OLLAMA_PORT` | `11434` | 同上 | 本机 Ollama 端口 |
| `COACH_CLOUD_BASE_URL` | 空 | 同上 | 云端模型的 HTTPS 接口地址，兼容 OpenAI 格式 |
| `COACH_CLOUD_MODEL` | 空 | 同上 | 云端模型名 |
| `COACH_CLOUD_KEY` | 空 | 同上 | 云端密钥，只留在本机 |
| `COACH_CLOUD_LABEL` | 模型名（云端） | 同上 | 回答下面显示的名字 |
| `COACH_CLOUD_NO_THINKING` | 关 | 同上 | 模型默认先输出思考过程时设为 `true` |
| `COACH_PORT` | `4324` | 同上 | 教练服务端口 |
| `COACH_ORIGINS` | 本机 4173、4175、5173 | 同上 | 允许访问服务的页面地址，逗号分隔 |
| `COACH_PER_MINUTE`、`COACH_PER_DAY` | `20`、`500` | 同上 | 提问频率上限 |
| `VITE_COACH_FLOW_URL` | `http://127.0.0.1:4324` | `apps/platform/.env.local` | 网页去哪里找教练服务 |
| `VITE_LOCAL_TTS_URL` | 空 | 同上 | 本机语音合成服务，可选 |

两个 `.local` 文件已在 `.gitignore` 中。仓库里没有任何密钥、令牌或个人信息。

## 依赖清单

精确版本以 `pnpm-lock.yaml` 为准，用 `--frozen-lockfile` 安装。

### 网页平台 `apps/platform`

| 运行依赖 | 版本 | 许可 | 用途 |
| --- | --- | --- | --- |
| react、react-dom | 19.2.8 | MIT | 页面 |
| @mediapipe/tasks-vision | 0.10.35 | Apache-2.0 | 浏览器内姿态与手部识别 |
| @radix-ui/react-alert-dialog | 1.1.23 | MIT | 确认弹窗 |
| lucide-react | 0.544.0 | ISC | 图标 |
| clsx、tailwind-merge | 2.1.1、3.6.0 | MIT | 样式类名拼接 |

| 开发依赖 | 版本 | 许可 | 用途 |
| --- | --- | --- | --- |
| typescript | 5.8.3 | Apache-2.0 | 类型检查 |
| vite、@vitejs/plugin-react | 7.3.6、5.2.0 | MIT | 构建 |
| tailwindcss、@tailwindcss/vite | 4.3.3 | MIT | 样式 |
| three、lucide | 0.160.0、0.468.0 | MIT、ISC | 赛车游戏与光球，构建时随游戏一起打包 |
| vitest | 3.2.7 | MIT | 单元测试 |
| @playwright/test | 1.63.0 | Apache-2.0 | 浏览器测试 |
| eslint 及插件、typescript-eslint | 9.39.5、8.69.0 | MIT | 代码检查 |

教练服务和 MCP 服务只用 Node.js 自带的模块，没有第三方运行依赖。

### 体感游戏工程 `apps/motion-games-lab/app`

摘苹果、林间划船、林间射箭的 TypeScript 工程，构建产物已经放在 `apps/island-games`，只在改动这三款游戏时才需要安装。

| 依赖 | 版本 | 许可 |
| --- | --- | --- |
| phaser | 3.90.0 | MIT |
| react、react-dom | 19.2.8 | MIT |
| @mediapipe/tasks-vision | 0.10.35 | Apache-2.0 |
| @tauri-apps/api | 2.12.1 | Apache-2.0 或 MIT |

### 模型训练（可选）

`numpy 2.4.1`、`scikit-learn 1.8.0`、`scipy 1.17.0`、`joblib 1.5.3`、`threadpoolctl 3.6.0`，见 `apps/platform/scripts/decision-model/requirements-training.txt`。训练好的权重已经在仓库里，运行网页不需要 Python。
