# 海岛游戏本机构建

在 apps/platform 用 Node 24、pnpm 12、Git 和 tar。先按仓库资产清单恢复 Poseverse 运行资源，其中困难赛道需要 eclipse-circuit-v5.glb，动作预览需要 action-demo 的三个 GLB。运行 `pnpm install --frozen-lockfile`，再运行 `pnpm dev` 或 `pnpm build`。浏览器打开 /games。游戏页需要 localhost 或 HTTPS。

- 设置 `ISLEWARD_ROOT` 指向本机 Isleward Git 根目录。默认寻找 FormPilot 仓库或 workspaces 同级的 Isleward。脚本用 git archive 只读取固定提交里的游戏目录：0d7f601 的两款指尖游戏、2f6694a 的三个 deliverables/island-game-trio 运行目录、83e7c10 的体感狮阵、de7ce43 的万物归匣（Isleward PR #80，已合入 main）、8d0bb52 的节奏同行（Isleward PR #76，已合入 main）、740f375 的指尖星防（Isleward PR #56，已合入 main），不依赖检出分支。缺少仓库时只打包赛车，显式指定了错误仓库或缺少提交会报错。无需启动旧的 5181 服务。
- 编译产物在 public/island，勿提交。打包后检查 island/games.json 和原许可证。普通 CI 不附带外部 Git 仓库和大文件，不能代替完整离线包验收。
- 指尖星防用同一套本地识别。岛上适配在 star-defense-island.js 和 star-defense-skin.css：画面按 720 的高度整体放大，一波 32–40 个目标，子弹总数不限、每六发装填一次，动作教学只在第一次出现，打完抬食指就继续。敌机 10 分、陨石 20 分、清空加 100 分。
- 两款指尖游戏使用本地 Tasks Vision、WASM 和 Poseverse 的 hand_landmarker_full.task。赛车保留原键盘、手势和身体模式。身体模式用本地 Pose Landmarker Lite，构建时从平台复制模型、Tasks Vision 脚本和配套 WASM，无需在线加载 Pose。
- 用 `pnpm build` 生成 dist 后，从 apps/platform 运行 `node scripts/island/verify-body.mjs`。使用 127.0.0.1:4291 临时预览生产包，在独立 Edge 上下文中用本地 step-jack.mp4 循环传给模拟摄像头，通过原生三项校准后跑基础上半身模式 60 秒。浏览器缩放系数为 0.5，游戏计时、跟踪暂停和摄像头识别保持原状。任意外部请求尝试、资源加载错误或跟踪暂停都会让验收失败。设置 ISLAND_EVIDENCE 可保存截图、逐段遥测和网络记录。
- 万物归匣和节奏同行改用平台自带的 Tasks Vision、WASM 和手部、姿态模型，运行时不联网。两者各有一份岛上样式（wanwu-skin.css、rhythm-skin.css），只放大字号和按钮，让站在 2 米外也能看清。万物归匣原本不计分，岛上按“第一次就放对”每件 10 分记战绩。节奏同行打包 35 首曲目（约 120 MB），曲目授权以该游戏的 THIRD_PARTY.md 为准，公开发布前需核对。
- 在 apps/poseverse 独立运行时先安装 apps/platform 锁定依赖。`npm run dev`、`npm start`、`npm run pack`、`npm run dist` 会准备本地识别文件。直接用静态服务器打开独立版前运行 `node tools/prepare-local-pose.mjs`。独立版首页仍沿用原有外部脚本，零外部请求验收覆盖海岛入口的赛车体感回合。
- 海岛默认使用手绘皮肤，可切换原版。独立版 Poseverse 沿用城市赛车和三维车模。
- 完成 `pnpm build` 后用 `pnpm exec playwright test --config playwright.island.config.ts` 跑本机 Edge 验收。使用独立的 4292 端口预览 dist，避免复用其他工作树的开发服务。测试只在隔离浏览器上下文中模拟输入和缩短时长。手部测试用替身验证本地文件地址与结算，不能替代摄像头实测。配好资源后可设置 ISLAND_EVIDENCE 保存截图。

同一个工作树的 dev 和 build 会生成相同路径的游戏文件，请等其中一个准备好后再启动另一个。中断时重新运行构建，核对 dist/island/games.json 列出十个游戏且各自 index.html 都引用 /island-bridge.js。海岛测试配置只对预览进程设置 FORMPILOT_PACKAGE_PUBLIC=manual，避免重新生成素材。生产构建时不要设置这个变量，否则 Vite 不会复制公共文件。

划船或射箭启动前可以选择动作工坊里已保存且能识别的动作。不选择时保留原操控。自创动作沿用游戏校准和摄像头，识别器确认一次合格动作后才会发出游戏事件。用“我的 → 游戏”查看本机成绩，或从记录返回相应地点。

战绩仅在原游戏发出结算事件时保存。未测量的准确度和稳定度为 null，已测量的比率为 0 到 1。每个本机档案保留最近 100 局，演示模式沿用平台的独立存储。教练在获得授权后查看战绩，发布模型只接收已支持编号的局数和最近游玩时间。

## 海岛手绘赛车

运行图、清单和来源登记在 `apps/poseverse/assets/racing/island/`。开发和构建直接从仓库复制，无需指定美术目录。海岛弹窗默认选择手绘，验收原版时将 `ISLAND_SKIN` 设为 `original`。

构建读取清单的 completed_assets，路径相对于清单目录。只复制运行用 PNG 和 WebP，不复制两张换色预览。车辆贴图位于 vehicles，画布统一 1024×768，后轮接地中点为 [512,650]。模型与贴图共用已有转向角，超过 ±0.045 切到相应姿态，回到 ±0.018 以内恢复正视。玩家使用 car_player_rear_center、left 和 right 三姿。对手三个方向均有独立结构和车漆层。先用 #55B2A8、#EEB848、#5C94CE 逐通道乘车漆 RGB，再叠加结构层，保留明暗及透明度。

基础模式使用原有直道行进距离和倒计时。困难模式按原环道采样位置和倾角贴合路面，保留原来的碰撞、车道、对手行为和圈数。两条路径共用手绘 HUD 和结算卡，实际分数、时间、进度和驾驶提示均来自游戏。

```powershell
pnpm exec playwright test --config playwright.island.config.ts -g "racing starts|2.5D steering"
$env:ISLAND_SKIN = "neon"
$env:ISLAND_RECORD = "1"
$env:ISLAND_EVIDENCE = "F:/ProjectEvidence/FormPilot/island-racing-replay"
node scripts/island/verify-body.mjs
```

第一条命令分别检查原版 GLB 和三姿车漆乘色。第二组命令在静态生产包上运行录像模拟摄像头。开启录屏时按原始像素比 1 保存 1152×704 浏览器帧和时间戳。frames.json 与 07-network.json 的 ms 都是 Unix 毫秒，可对照游戏 elapsed 区分真实采集时间与游戏计时。复测请使用独立证据目录。

模拟摄像头使用本机已有的 `apps/platform/public/assets/demos/step-jack.mp4`。来源为 Rutube 视频片段，仓库 `assets-manifest/platform.json` 标记为 `licence-unconfirmed`，使用及再分发许可均未确认。该文件 SHA256 为 `4f4bedc6384acb57b29f93236d6fee3fe7e901439732456607a08168c2bad486`，与清单一致。仅用于本地模拟摄像头复测，原录像、录屏和含录像画面的截图均未提交。对外展示或分发前须确认授权或替换为已获许可的录像。
