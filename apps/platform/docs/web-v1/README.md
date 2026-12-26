# 页面与路由说明

六大板块的页面、路由和数据来源。安装与运行见[根 README](../../../../README.md)。

## 1. 构建方式

- `pnpm competition:build` 是参赛构建：推荐模型 M1/M2 启用，规则随时可以接管。普通 `pnpm build` 只用规则推荐。
- 功法的数字人影片不进 Git，缺少时详情页提示示范暂时无法播放；放回方法见 [RUNNING.md](../../../../docs/submission/RUNNING.md)。

## 2. 六大板块与路由

| 板块 | 路由 | 实现 | 数据来源 |
| --- | --- | --- | --- |
| 首页 | `/` | `pages/Web/HomeV1Page.tsx` | 本机热身 / 功法 / 我的动作记录（`features/web/webHistory.ts`） |
| 训练中心 | `/training` | `pages/Web/TrainingCenterPage.tsx` | 6 个标准动作（`FREE_TRAINING_OPTIONS`）、动作工坊动作库 |
| 功法训练 | `/routines`、`/routines/:id`、`/routines/:id/train` | `pages/Web/RoutinesV1Page.tsx` + 既有 `RoutineEntryPage`/`RoutineTrainingPage` | `ROUTINE_PROGRAMS`、功法跟练记录 |
| 海岛游戏 | `/games`（`?game=<id>` 直接打开准备弹窗） | `pages/Web/GamesCenterPage.tsx` | `public/island` 里的十款游戏，页面内运行（`scripts/island/README.md`） |
| AI Coach | `/coach`（`?view=profile` 跳过开场页） | `pages/Web/CoachPage.tsx` | `recommendCoachDecision`（fp-coach-decision/v1） |
| 我的 | `/me`、`/me/settings`、`/history`、`/report/:id`、`/workshop` | `pages/Web/MePage.tsx`、`SettingsPage.tsx` + 既有历史 / 报告 / 动作工坊 | 本机记录 |

保留的既有路由：`/smart-training`、`/train`（含 `/?demo=1…` 诊断入口）、`/history`、`/report/:id`、`/workshop`、`/workshop/new`、`/workshop/:id`、`/workshop/:id/train`。未知路径显示“没有找到这个页面”。

### 2.1 家庭主线

点头像进门 → 两分钟快筛 → 三张牌（想练、想玩、陪家人）→ 练或玩 → 岛上长东西。

| 页面 | 路由 | 实现 | 数据 |
| --- | --- | --- | --- |
| 今日 | `/today` | `pages/Today/TodayPage.tsx`，发牌规则 `features/vitality/cards.ts` | 家人档案 `formpilot.family:v1`；第一个人沿用原来的记录键，其他人的键前加 `formpilot.member:<id>:`（`features/family/memberScope.ts`），所以每个人的记录、报告和建议互不相混 |
| 活力快筛 | `/today/check`（`?go=1` 直接开摄像头） | `pages/Today/VitalityCheckPage.tsx`；测量 `measure.ts`、流程 `protocol.ts`、只和自己比 `assess.ts` | `formpilot.vitality:v1` |
| 一人一局 | `/games?game=<id>&relay=<家人>` | `features/family/relay.ts`、`components/family/RelayOverlay.tsx` | 每局战绩记到正在玩的人名下 |
| 岛跟着全家长 | `/games` | `features/island/growth.ts`、`components/island/IslandGrowth.tsx` | 由全家的记录算出；哪天谁动过另记在 `formpilot.family-days:v1`，旧记录被挤掉后灯笼也不会少算 |

快筛里的教练是自己的数字人，用全身短片（`features/coach/clips.ts`）。台词全部是本机录好的人声（`features/voice/companion/lines.json`），不联网。

## 3. 样式

- `src/styles/web-v1.css` 由 `scripts/build-web-v1-styles.mjs` 从设计稿生成，选择器带 `.fpw` 作用域，不手改；平台自己的样式在 `src/styles/web-v1-platform.css`。
- 训练进行页不显示手机底部导航，避免遮住控制按钮。

## 4. 演示数据与真实数据

- 原型中的睡眠、心率、步数、卡路里、“200+ 训练者”、“林同学”等演示数字全部移除。首页浮动卡片改为本机真实训练事实（今日 / 本周 / 连续 / 累计次数、最近训练、我的动作数）或目录事实（4 套功法、6 个动作、10 款游戏）；没有记录时显示 0 与首次使用文案。
- 趋势图只用“可靠的热身完整训练”综合评分（与历史页相同规则），不少于 2 次才显示；功法、我的动作和游戏不并入。
- 游戏成绩不写入训练记录，“我的 → 游戏”筛选明确说明。

## 5. AI Coach 与决策模型

- 调用：`runCoachDecision`（`pages/Web/CoachPage.tsx`）= `collectLocalDecisionInput(profile, {consent})` → `recommendCoachDecision(input, { mode })`。不传 `allowExperimentalModel`。
- 模式开关 `src/app/coachDecisionConfig.ts`：普通开发 / 构建 `off`；`shadow` 仅在 `VITE_COACH_DECISION_MODE=shadow` 构建或 DEV 下 `?coachMode=shadow` 时启用；**竞赛构建（`--mode competition`）为 `active` 并显式传入 `allowExperimentalModel: true`**。模式只由构建模式决定，URL / localStorage / 用户操作都不能开启 ACTIVE（有单测与生产构建 E2E）。
- ACTIVE 展示：模型身份与版本、完整性校验、每项适配度（注明不是医学概率）、特征贡献、首选把握、弃权与回退原因、数据来源；弃权或任何异常回退规则推荐。
- 流程：画像（目标 / 困难 / 部位 / 偏好）→ 风险确认 → “我已了解”→ 数据授权（默认仅画像；勾选后才读取本机功法记录）→ 推荐。
- 展示：`display.result` 的章节 / 功法 / 游戏、每项理由与依据、固定五问（`display.answers`）、推荐计划、下一步建议；章节直接跳转 `/routines/:id/train?form=…`，游戏跳转 `/games?game=…`（十款海岛游戏都能从卡片直接打开）。
- `safety_hold` 只显示暂停与专业咨询提示；`profile_required` 引导补全画像；模型弃权回退规则并提示。
- SHADOW 开发面板：模型排序、适配度、前 6 个特征贡献条形图、置信度、回退 / 弃权原因、模型发布号；日志写入 `localStorage['formpilot.coach-decision-shadow-log:v1']`（`toShadowLogEntry`，只含内容 ID、结果和耗时），可导出 / 清空，不上传。
- 模型身份始终标注「实验性模型：合成场景分级标签训练，项目负责人已审阅标签，尚未进行独立人工或专家验证」（2026-11-09 起，见 `docs/ai-coach-agent/decision-model/OWNER_LABEL_REVIEW.md`）。
- 视觉：AI 教练首屏与头像使用透明 WebM 光球（`src/components/web/CoachOrb.tsx`）：先显示 poster，视频解码后接管；减少动态效果时不加载视频；离开屏幕或标签页隐藏时暂停；视频失败保留 poster。素材来源见 `public/web-v1/ASSET_SOURCES.md`。决策模型目录（`features/coachAgent/decisionModel/**`）、权重、契约、Guard 未改动。

## 6. 海岛

- `/games` 是一张海岛地图，十款游戏在页面里直接打开，不需要另外启动服务；构建方式见 [scripts/island/README.md](../../scripts/island/README.md)。
- 游戏的开始、结算和返回通过 `/island-bridge.js` 与平台通信，战绩只在游戏自己发出结算时保存；没测到的数据留空，不补数字。
- 岛上的变化由全家的训练和游戏记录算出，见 `features/island/growth.ts`。

## 7. 测试

```powershell
pnpm typecheck
pnpm lint
pnpm test
pnpm test:e2e
```

浏览器测试里的摄像头、合成姿态和本机记录都是模拟输入，不等于真人站在摄像头前试用。
