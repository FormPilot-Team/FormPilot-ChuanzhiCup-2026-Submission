# 海边赛车道

海岛上的体感赛车：车自己往前开，身体左右侧倾选路线，双手上举冲刺；也可以改用手势或键盘。它来自团队更早的体感项目 PoseVerse，本仓库只收录赛车用到的代码、模型和美术，由 `apps/platform/scripts/island/racing.mjs` 接进平台。

- `js/`：赛车场景、动力、对手、天气、计分和输入（键盘、手势、身体三种），其余模块是同一项目共用的运行时。
- `assets/racing/island/`：海岛手绘皮肤，逐张来源见 `racing_assets_manifest.json`。
- `tools/prepare-local-pose.mjs`：把姿态识别组件换成本机文件，运行时不联网。
- 困难模式的赛道模型 `assets/racing/circuit/eclipse-circuit-v5.glb` 有 59 MB，没有放进仓库；缺少时用简化赛道。

第三方素材与组件的许可：`assets/racing/licenses/`（Kenney、Poly Haven，CC0）、`assets/pbr/polyhaven/LICENSES.md`（CC0）、`assets/models/licenses/`（MediaPipe Apache-2.0、siMLPe MIT、手掌追踪参考实现 Apache-2.0）。
