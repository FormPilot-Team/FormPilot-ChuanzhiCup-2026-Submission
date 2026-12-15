# 海岛游戏本机构建

在 apps/platform 用 Node 24、pnpm 12、Git 和 tar。先按仓库资产清单恢复 Poseverse 运行资源，其中困难赛道需要 eclipse-circuit-v5.glb，动作预览需要 action-demo 的三个 GLB。运行 `pnpm install --frozen-lockfile`，再运行 `pnpm dev` 或 `pnpm build`。浏览器打开 /games。游戏页需要 localhost 或 HTTPS。

- 设置 `ISLEWARD_ROOT` 指向本机 Isleward Git 根目录。默认寻找 FormPilot 仓库或 workspaces 同级的 Isleward。脚本用 git archive 只读取 0d7f601 的两个 h5/games 子目录和 2f6694a 的三个 deliverables/island-game-trio 运行目录，不依赖检出分支。缺少仓库时只打包赛车，显式指定了错误仓库或缺少提交会报错。无需启动旧的 5181 服务。
- 编译产物在 public/island，勿提交。打包后检查 island/games.json 和原许可证。普通 CI 不附带外部 Git 仓库和大文件，不能代替完整离线包验收。
- 两款指尖游戏使用本地 Tasks Vision、WASM 和 Poseverse 的 hand_landmarker_full.task。赛车保留原键盘、手势和身体模式。身体模式用本地 Pose Landmarker Lite，构建时从平台复制模型、Tasks Vision 脚本和配套 WASM，无需在线加载 Pose。
- 用 `pnpm build` 生成 dist 后，从 apps/platform 运行 `node scripts/island/verify-body.mjs`。使用 127.0.0.1:4291 临时预览生产包，在独立 Edge 上下文中用本地 step-jack.mp4 循环传给模拟摄像头，通过原生三项校准后跑基础上半身模式 60 秒。浏览器缩放系数为 0.5，游戏计时、跟踪暂停和摄像头识别保持原状。任意外部请求尝试、资源加载错误或跟踪暂停都会让验收失败。设置 ISLAND_EVIDENCE 可保存截图、逐段遥测和网络记录。
- 在 apps/poseverse 独立运行时先安装 apps/platform 锁定依赖。`npm run dev`、`npm start`、`npm run pack`、`npm run dist` 会准备本地识别文件。直接用静态服务器打开独立版前运行 `node tools/prepare-local-pose.mjs`。独立版首页仍沿用原有外部脚本，零外部请求验收覆盖海岛入口的赛车体感回合。
- 只为审核通过的美术目录设置 `ISLAND_NEON_ROOT`。支持相对路径 textures/sky_city.jpg、env/sky_night.hdr、models/eclipse-racecar-v1.glb，替换项须兼容原规格。没有提供时“海岛手绘”选项禁用，默认使用原版。赛道碰撞模型、操控代码不会被替换。
- 用 `pnpm exec playwright test tests/e2e/island.spec.ts` 跑本机 Edge 验收。测试只在隔离浏览器上下文中模拟输入和缩短时长。手部测试用替身验证本地文件地址与结算，不能替代摄像头实测。配好资源后可设置 ISLAND_EVIDENCE 保存截图。

同一个工作树的 dev 和 build 会生成相同路径的游戏文件，请等其中一个准备好后再启动另一个。中断时重新运行构建，核对 dist/island/games.json 列出六个游戏且各自 index.html 都引用 /island-bridge.js。已完成构建时，可在当前测试进程设置 FORMPILOT_PACKAGE_PUBLIC=manual 让 Playwright 复用现有 public 目录。不要在生产构建时设置这个变量，否则 Vite 不会复制公共文件。

划船或射箭启动前可以选择动作工坊里已保存且能识别的动作。不选择时保留原操控。自创动作沿用游戏校准和摄像头，识别器确认一次合格动作后才会发出游戏事件。用“我的 → 游戏”查看本机成绩，或从记录返回相应地点。

战绩仅在原游戏发出结算事件时保存。未测量的准确度和稳定度为 null，已测量的比率为 0 到 1。每个本机档案保留最近 100 局，演示模式沿用平台的独立存储。教练在获得授权后查看战绩，发布模型只接收已支持编号的局数和最近游玩时间。
