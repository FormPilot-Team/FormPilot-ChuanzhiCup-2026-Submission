# FormPilot 家庭 AI 运动教练

一个浏览器，一个普通摄像头，家里就有了一位看得见你的教练：会示范，会提醒，会等你跟上，累了会劝你歇一歇；你自己的动作，也能教给它。

传智杯 AI WEB 网页开发挑战赛 · 国赛作品 · 选题方向“AI 健康与生活服务 / 智能运动指导平台” · 作品版本 **V1.3.0**

[项目介绍](#项目介绍) · [技术架构](#技术架构) · [安装与运行](#安装与运行) · [环境变量](#环境变量) · [测试](#测试) · [目录](#目录) · [素材与许可](#素材与许可) · [团队](#团队)

![FormPilot 的跟练、游戏中心、功法训练、动作工坊和 AI Coach 页面](docs/submission/images/product.jpg)

## 项目介绍

健身应用把教练装进了视频里，但视频看不见你。FormPilot 用摄像头看懂身体的 33 个关键点，四套功法和六个基础动作都有完整示范，动作没到位当场提醒，练完给出有依据的报告，再由自建的教练智能体告诉你接下来怎么练。它面向的不是健身爱好者，而是一家人：想把功法练对的长辈、放学后坐不住也动不起来的孩子、久坐一天的上班族。

| 板块 | 能做什么 |
| --- | --- |
| 首页 | 点自己的头像进门，两分钟看看今天的状态，拿到三张牌：想练、想玩、陪家人 |
| 训练中心 | 六个基础动作：肩部环绕、双臂上举、侧平举、侧步开合、徒手深蹲、交替提膝；自己在动作工坊里教的动作，也从这里开始练 |
| 功法训练 | 八段锦、太极拳、五禽戏、易筋经，从头到尾完整示范，整套或单式跟练 |
| 游戏中心 | 一座海岛，十款体感游戏；练过玩过，岛上的果树会开花、灯塔会长高 |
| AI Coach | 说出目标和不舒服的地方，拿到推荐和理由；随口提问，逐句回答，每条附出处 |
| 我的 | 训练报告、历史变化、家庭成员、设备与设置，以及动作工坊 |

| 十款体感游戏，每款练一种能力 | AI 教练，每条回答都有出处 |
| --- | --- |
| ![十款体感游戏](docs/submission/images/games.jpg) | ![AI 教练回答动作问题](docs/submission/images/chat.jpg) |
| **练完就有报告，写明依据** | **全家一起养大的海岛** |
| ![训练报告](docs/submission/images/report.jpg) | ![海岛地图](docs/submission/images/island.jpg) |

**摄像头画面只在浏览器里用于识别，不录像、不上传。** 训练记录存在本机浏览器；教练要读记录，必须由用户在页面上勾选授权。

### 动作工坊：自己的动作，也能教给它

康复师布置的动作、体育课的动作、自己编的动作，内置内容里不一定有。在动作工坊里，四步就能把它变成可以跟练的训练：

1. **动作信息。** 写下名称、部位和目标次数。
2. **示范采集。** 对着摄像头摆好开始和完成两个姿势，各保持约 1 秒；也可以用已有的视频。两个姿势之间的路径自动生成，重点关节由系统找出来。
3. **识别测试。** 按平时的节奏做几次，动作进度和每条要求当场可见，3 次全部达标才算通过。
4. **保存并训练。** 计次、纠正、出报告，和内置动作走同一条流程。

![动作工坊：摆好两个姿势，选识别重点，当场测试，正式训练](docs/submission/images/workshop.jpg)

测试和正式训练用的是同一个识别器，试得过，就练得了。存下来的只有身体关键点，没有摄像头画面；每个动作可以导出成一个 JSON 文件，家人或学生导入后就能练。代码在 `apps/platform/src/features/workshop/` 和 `apps/platform/src/pages/Workshop/`。

### 需求从现场来

- **用户调研。** 2026 年 7 月，团队在 ChinaJoy 现场收回 100 余份玩家问卷，85% 以上愿意用体感游戏锻炼；50 余份开发者问卷里，70% 以上认为反馈太慢是体感体验的痛点。十款体感游戏和全部在本机完成的识别，都从这里来。
- **医工协作。** 团队与福建医科大学康复医学与医工交叉相关学科团队一起打磨动作评估规范和安全边界：规范写成规则和阈值，边界写成智能体的第一道安全检查。

### 国赛版本做了什么

- **看懂动作。** 姿态引擎 v2 把识别延迟从 117 毫秒降到 56 毫秒，静止时的抖动减少三分之一。
- **预见下一秒。** 自研动作世界模型让示范学会等人，画面上还能看见一秒之后的自己。模型 1,750 个参数，每帧 0.02 毫秒。
- **知道怎么教。** 训练中决策引擎每秒判断学员卡在哪里：没听懂就换个说法，不会就拆开教，累了就劝歇，没把握就不打扰。
- **说得有依据。** 教练智能体先过安全检查，再查 244 条知识，由本机大模型组织回答，逐句核对后才显示。中位用时 1.2 秒，断网也能问。
- **让人愿意天天来。** 四套功法的完整示范、十款体感游戏、一座全家一起养大的海岛。

## 技术架构

![系统架构：交互层、感知与评估层、模型与决策层、智能体层、数据与运行层](docs/submission/images/architecture.png)

一次跟练的数据这样流动：摄像头画面在浏览器里变成 33 个关键点，关键点变成动作次数、相似度和规范得分；世界模型据此调整示范的快慢，决策引擎据此决定要不要开口；练完的记录存在本机，推荐模型用它排出下一步。

提问走另一条路，六步都由代码掌舵，大模型只在第四步写说明：

![教练智能体的六步：安全检查、判断意图、备料、组织回答、逐条核对、逐句显示](docs/submission/images/coach-flow.png)

层与层之间有一条硬边界：摄像头画面只进入感知层，用完即弃；智能体只拿到整理好的文字结果，看不到画面，也改不了分数。

| 用到的技术 | 版本 | 用在哪里 |
| --- | --- | --- |
| React · TypeScript · Vite · Tailwind CSS | 19.2.8 · 5.8.3 · 7.3.6 · 4.3.3 | 页面与构建 |
| MediaPipe Tasks Vision | 0.10.35 | 浏览器内姿态与手部识别 |
| Phaser · Three.js | 3.90 · 0.160 | 体感游戏、粒子光球 |
| Ollama + Qwen3-4B（4 位量化） | 0.40.13 · `qwen3:4b-instruct-2507-q4_K_M` | 教练智能体的语言生成，可换成任何兼容 OpenAI 接口的云端模型 |
| Node.js | 24 | 教练服务与 MCP 服务，没有第三方运行依赖 |
| Vitest · Playwright | 3.2.7 · 1.63.0 | 单元测试与浏览器全流程测试 |

### AI 部分的代码在哪里

| 能力 | 代码 | 说明文档 |
| --- | --- | --- |
| 姿态引擎 v2 | `apps/platform/src/features/pose/` | [ENGINE_V2_SMOOTHING](apps/platform/docs/engine/ENGINE_V2_SMOOTHING.md) |
| 动作世界模型 | `apps/platform/src/features/worldModel/`，训练脚本 `apps/platform/scripts/engine/wm2/` | [WORLD_MODEL_V2](apps/platform/docs/engine/WORLD_MODEL_V2.md) |
| 训练中决策引擎 | `apps/platform/src/features/adaptiveTraining/` | [DECISION_ENGINE_V2](apps/platform/docs/adaptive-training/DECISION_ENGINE_V2.md) |
| 训练推荐模型 M1 / M2 | `apps/platform/src/features/coachAgent/decisionModel/`，训练脚本 `apps/platform/scripts/decision-model/` | [MODEL_REPORT](apps/platform/docs/ai-coach-agent/decision-model/MODEL_REPORT.md) |
| 教练智能体（六步流程） | `apps/platform/server/coachFlow/`、`src/features/coachLlm/flow/` | [COACH_FLOW](apps/platform/docs/ai-coach-agent/COACH_FLOW.md) |
| 知识库与检索 | `apps/platform/src/features/coachLlm/`（中文 BM25 + 实体链接） | 同上 |
| MCP 服务 | `apps/platform/server/mcp/` | [MCP](apps/platform/docs/ai-coach-agent/MCP.md) |
| 动作规范与评分 | `apps/platform/src/features/scoring/`、`src/features/analysis/`、`src/features/routines/analyzers/` | [SCORING_V2](apps/platform/docs/scoring/SCORING_V2.md) |

## 安装与运行

需要 **Node.js 24**（22.18 以上也可以）、**pnpm 12**、Edge 或 Chrome、一个摄像头。以下命令都在仓库根目录执行。

### 1. 打开网页

```powershell
pnpm --dir apps/platform install --frozen-lockfile
pnpm --dir apps/platform competition:build
pnpm --dir apps/platform competition:preview
```

打开 **http://localhost:4175/**。基础训练、海岛、报告和推荐到这一步就都能用；功法跟练还要放回示范影片，见[仓库里没有的东西](#仓库里没有的东西)；AI 教练先由规则和知识库回答，回答下面会写明。

开发时用 `pnpm --dir apps/platform dev`，地址是 http://localhost:5173/。

### 2. 让教练用上本机大模型（可选）

安装 [Ollama](https://ollama.com)，准备模型（约 2.5 GB，8 GB 显存的笔记本就能跑）：

```powershell
ollama pull qwen3:4b-instruct-2507-q4_K_M
```

另开一个终端启动教练服务：

```powershell
pnpm --dir apps/platform coach:serve
```

回到 AI 教练页，状态会变成“本机回答”。服务只监听 127.0.0.1，只接受本机页面的请求。想换成云端模型，见[环境变量](#环境变量)。

### 3. 让别的 AI 客户端调用（可选）

```powershell
pnpm --dir apps/platform mcp:build
```

在支持 MCP 的客户端里加上：

```json
{ "mcpServers": { "formpilot": { "command": "node", "args": ["<仓库>/apps/platform/dist-coach-flow/mcp-server.mjs"] } } }
```

五个工具：`search_knowledge`、`get_catalog`、`explain_game`、`recommend_training`、`ask_coach`，全部只读。

更多步骤（素材恢复、端口、打包成单个程序、常见问题）见[运行说明](docs/submission/RUNNING.md)，版本与依赖清单见[环境配置说明](docs/submission/ENVIRONMENT.md)。

### 仓库里没有的东西

| 没有放进来的 | 原因 | 缺少时会怎样 |
| --- | --- | --- |
| 四套功法的数字人影片（约 465 MB） | 体积大，音轨不单独公开 | 功法页提示示范暂时无法播放，其他板块不受影响；放回影片即可完整跟练 |
| 节奏同行的 35 首乐曲 | 音乐另有授权 | 地图上点开这一款会提示缺少游戏包，其余九款照常可玩 |
| 赛车困难模式的赛道模型（59 MB） | 体积大 | 困难模式用简化赛道 |
| 大模型权重 | 约 2.5 GB | 教练由规则和知识库回答 |

演示视频和 Windows 单文件程序使用的是包含以上素材的完整版本。

## 环境变量

不设任何变量就能运行。需要调整时，复制根目录的 [.env.example](.env.example) 到 `apps/platform/.env.coach.local`（教练服务）或 `apps/platform/.env.local`（网页构建），这两个文件都不进 Git。

| 变量 | 默认 | 作用 |
| --- | --- | --- |
| `COACH_MODEL_ORDER` | `local` | 先用哪个模型：`local`、`cloud,local` 或 `cloud` |
| `COACH_OLLAMA_PORT` | `11434` | 本机 Ollama 端口 |
| `COACH_CLOUD_BASE_URL` / `_MODEL` / `_KEY` / `_LABEL` | 空 | 兼容 OpenAI 接口的云端模型；密钥只放在本机文件里 |
| `COACH_PORT` | `4324` | 教练服务端口，只监听本机 |
| `COACH_ORIGINS` | 本机常用端口 | 允许访问服务的页面地址 |
| `COACH_PER_MINUTE` / `COACH_PER_DAY` | `20` / `500` | 提问频率上限 |
| `VITE_COACH_FLOW_URL` | `http://127.0.0.1:4324` | 网页去哪里找教练服务 |

## 测试

```powershell
pnpm --dir apps/platform typecheck
pnpm --dir apps/platform lint
pnpm --dir apps/platform test
pnpm --dir apps/platform test:e2e
```

| 测试 | 结果（Windows 11、Node.js 24、Edge） |
| --- | --- |
| 单元与集成测试 | 2,628 项，全部通过 |
| 浏览器全流程测试 | 278 项：274 项通过；4 项要用没有放进仓库的第三方视频和乐曲，自动跳过 |

产品主线共有 2,742 项单元测试，多出的部分属于没有参赛的实验模块。浏览器测试要先放回功法影片，见[运行说明](docs/submission/RUNNING.md)第 4 节和第 6 节。

真实模型的评测单独运行：先启动教练服务，再执行 `pnpm --dir apps/platform exec vitest run -c vitest.llm-eval.config.ts`。浏览器测试使用合成姿态和本机记录，不代替真人站在摄像头前试用。

## 目录

```text
apps/platform/                 网页平台
  src/pages/                   页面（全部懒加载）
  src/features/                姿态引擎、世界模型、训练决策、功法、海岛、家庭、动作工坊、教练、报告
  server/coachFlow/            教练服务：六步流程
  server/mcp/                  MCP 服务
  scripts/                     构建、训练、评测与打包脚本
  tests/                       单元测试、浏览器测试、真实模型评测
  docs/                        算法规格与模型报告
apps/island-games/             海岛上的九款体感游戏
apps/poseverse/                海边赛车道
apps/motion-games-lab/app/     摘苹果、划船、射箭的 TypeScript 工程
assets-manifest/               不进 Git 的素材清单与校验值
docs/submission/               运行、环境、来源、素材说明
third-party/                   第三方许可全文
```

## 素材与许可

第三方组件与素材的来源和许可见[素材与许可](docs/submission/ASSETS_AND_LICENSES.md)，开发历史的来源见[来源说明](docs/submission/PROVENANCE.md)。团队原创代码和美术目前没有声明开放许可证，供大赛评审查阅。

## 适用范围

FormPilot 是练习中的提示与评估辅助，不做诊断，不替代治疗；身体不适时请先咨询医生。单个摄像头看到的是二维画面，转身、遮挡和光线会影响观察，看不清的部分不打分。推荐模型的偏好标签由团队基于多维合成场景分级构建并由项目负责人审阅；训练中决策与示范调速的结果来自闭环评测，后续将用多人采集继续校准。演示视频中的家庭成员与历史记录为产品内置演示数据。

## 团队

- **队名**：比奇堡全队
- **学校**：福建师范大学 计算机与网络空间安全学院
- **指导老师**：张跃欣

| 成员 | 分工 |
| --- | --- |
| 申晗（队长） | 总体规划与架构；教练智能体、知识库与安全规则；材料统筹 |
| 王思远 | 姿态识别与动作评估；动作世界模型、训练决策与推荐模型 |
| 王子凌 | 体感游戏与海岛美术；示范展示；界面与交互 |

调研和原型从 2026 年 7 月开始；从 9 月的第一个可用版本起，每一步都留有提交记录，见[提交历史](https://github.com/FormPilot-Team/FormPilot-ChuanzhiCup-2026-Submission/commits/submission)。
