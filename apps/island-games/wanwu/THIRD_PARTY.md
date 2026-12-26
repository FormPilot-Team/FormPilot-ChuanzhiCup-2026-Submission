# 万物归匣 · 素材与第三方清单

接入平台后，识别组件统一换成平台自带的 MediaPipe Tasks Vision 0.10.35 和本机模型文件，运行时不联网；下面列出的是游戏单独运行时的依赖。

## 识别组件

| 名称 | 固定版本 | 许可 |
| --- | --- | --- |
| [`@mediapipe/tasks-vision`](https://github.com/google-ai-edge/mediapipe) | 1.2.2 | Apache-2.0，`licenses/apache-2.0.txt` |
| [Hand Landmarker](https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task) | float16/1，SHA-256 `fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1` | Apache-2.0，`licenses/mediapipe-apache-2.0.txt` |
| [Pose Landmarker Lite](https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task) | float16/1，SHA-256 `59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a` | Apache-2.0，`licenses/mediapipe-apache-2.0.txt` |

## 声音

来自 OpenGameArt，发布页均标为 CC0 1.0，逐文件来源与校验值见 [assets/audio/SOURCES.md](assets/audio/SOURCES.md)，许可全文见 `licenses/cc0-1.0.txt`。

- “Happy Clappy Loop”，OwlishMedia：<https://opengameart.org/content/happy-clappy-loop>
- “UI Sound Effects”，Robin Lamb：<https://opengameart.org/content/ui-sound-effects-button-clicks-user-feedback-notifications>

## 图像

工坊与衣橱背景、工具和衣物插图由团队使用 AI 绘图工具生成，再裁切、抠图加工。界面使用系统字体。
