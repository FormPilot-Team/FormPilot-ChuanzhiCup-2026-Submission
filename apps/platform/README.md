# FormPilot 网页平台

React + TypeScript + Vite。安装、运行和环境变量见[根 README](../../README.md)与[运行说明](../../docs/submission/RUNNING.md)。

```powershell
pnpm install --frozen-lockfile
pnpm dev                                          # 开发，http://localhost:5173/
pnpm competition:build; pnpm competition:preview  # 参赛版，http://localhost:4175/
pnpm coach:serve                                  # 教练服务（可选）
pnpm mcp:build                                    # MCP 服务（可选）
```

检查：`pnpm typecheck`、`pnpm lint`、`pnpm test`、`pnpm test:e2e`。

| 目录 | 内容 |
| --- | --- |
| `src/pages/` | 页面，全部懒加载；路由说明见 [docs/web-v1/README.md](docs/web-v1/README.md) |
| `src/features/pose/` | 姿态识别与引擎 v2 滤波 |
| `src/features/worldModel/` | 动作世界模型：示范调速、一秒后的你 |
| `src/features/adaptiveTraining/` | 训练中决策引擎 |
| `src/features/coachAgent/decisionModel/` | 推荐模型 M1 / M2 |
| `src/features/coachLlm/` | 知识库、检索、安全规则和对话 |
| `src/features/scoring/`、`analysis/`、`routines/analyzers/` | 动作规范、评分与报告 |
| `src/features/island/`、`family/`、`vitality/` | 海岛、家庭与两分钟快筛 |
| `server/coachFlow/`、`server/mcp/` | 教练服务、MCP 服务 |
| `scripts/` | 游戏构建、模型训练与评测、打包 |
| `docs/` | 算法规格、模型报告、评测数据 |
