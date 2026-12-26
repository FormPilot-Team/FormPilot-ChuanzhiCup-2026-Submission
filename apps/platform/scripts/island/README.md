# 海岛游戏构建

`pnpm dev` 和 `pnpm build` 会先运行 `node scripts/island/build.mjs`，把各款游戏整理到 `public/island/`（构建产物，不进 Git），页面在 `/games` 里直接打开它们。

## 游戏从哪里来

| 游戏 | 源码位置 |
| --- | --- |
| 摘苹果、林间划船、林间射箭 | `apps/island-games/apple`、`boating`、`archery`：TypeScript 工程 `apps/motion-games-lab/app` 换上海岛美术后的构建产物 |
| 同色出击、指尖单词探险 | `apps/island-games/color-match`、`english-touch` |
| 体感狮阵、万物归匣、指尖星防、节奏同行 | `apps/island-games/lion`、`wanwu`、`star-defense`、`rhythm` |
| 海边赛车道 | `apps/poseverse` |

每款游戏对应的开发版本记录在 `apps/island-games/sources.json`。

## 构建时做的事

- **全部改用本机识别**：游戏原来从网上加载的识别组件和模型，换成平台自带的 MediaPipe Tasks Vision、WASM 和模型文件，运行时不联网。
- **接到海岛上**：每款游戏的入口页加载 `/island-bridge.js`，开始、结算、返回都通过它和平台说话；战绩只在游戏自己发出结算时保存，没测到的准确度和稳定度记为空，不补数字。
- **让两米外的人看得清**：`trio-skin.css`、`wanwu-skin.css`、`rhythm-skin.css`、`star-defense-skin.css` 放大字号和按钮；`titles/` 是四款游戏的标题页。
- **挂不上就报错**：每处改动都要求原文恰好出现一次，上游改了对不上时构建直接失败，不会悄悄漏掉。

节奏同行的 35 首乐曲另有授权，不在仓库里。没有乐曲时构建跳过这一款，其余九款照常可玩；把乐曲放回 `apps/island-games/rhythm/audio/` 再构建即可。

海边赛车道的困难模式另需一个 59 MB 的赛道模型 `apps/poseverse/assets/racing/circuit/eclipse-circuit-v5.glb`，没有它时用简化赛道，基础模式不受影响。

## 自创动作玩游戏

划船和射箭开始前，可以选一个在动作工坊里录好的动作来操控。识别器确认一次合格动作后才发出游戏事件；不选时保留原来的操控。

## 检查

```powershell
pnpm build
pnpm exec playwright test --config playwright.island.config.ts
```

测试用替身验证本机文件地址、开始、结算和返回，不代替真人站在摄像头前试玩。`dev` 和 `build` 会写同一个目录，不要同时启动。
