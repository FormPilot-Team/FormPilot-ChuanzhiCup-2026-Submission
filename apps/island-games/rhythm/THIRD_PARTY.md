# 节奏同行 · 素材与第三方清单

接入平台后，识别组件统一换成平台自带的 MediaPipe Tasks Vision 0.10.35 和本机模型文件，运行时不联网；下面列出的是游戏单独运行时的依赖。

## 识别组件

- [`@mediapipe/tasks-vision`](https://registry.npmjs.org/@mediapipe/tasks-vision/-/tasks-vision-0.10.35.tgz) 0.10.35，Apache-2.0，`LICENSES/MEDIAPIPE-LICENSE.txt`
- [Hand Landmarker](https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task)、[Pose Landmarker Lite](https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task)，Apache-2.0

## 视觉与动效

- Lens 1.1.0-showcase.1，MIT，`LENS-LICENSE.txt`、`LICENSES/LENS-INTERNAL-LICENSE.txt`
- Lattice，`lattice/LICENSE.txt`、`LICENSES/LATTICE-LICENSE.txt`
- Three.js（随 Lattice 附带），MIT，`LICENSES/THREE-LICENSE.txt`
- GSAP 3.15.1（`vendor/gsap.min.js`），Copyright GreenSock，按 [GSAP 标准许可](https://gsap.com/standard-license)使用

## 美术

- `art/*.svg` 与界面装饰由团队用 SVG 和 CSS 绘制。
- `art/sea-breeze.png`（滨海木栈道与亭台背景）由团队使用 AI 绘图工具生成。
- 界面使用系统字体。

## 音乐

35 首乐曲和结算音乐另有授权，不在本仓库里。命中音效由 Web Audio 合成。
