# 依赖与素材来源

接入平台后，识别组件统一换成平台自带的 MediaPipe Tasks Vision 0.10.35 和本机模型文件，运行时不联网；下面列出的是游戏单独运行时的依赖。

| 项目 | 来源与处理 |
|---|---|
| MediaPipe Hands | 浏览器通过 jsDelivr 加载固定 npm 版本 `@mediapipe/hands@0.4.1675469240` 的 JavaScript、WASM 和运行模型。包声明许可为 Apache-2.0。 |
| 集市背景与商品图集 | 为本游戏使用图像生成工具制作。库内的 market.webp 与 items.webp 为运行所用源图。道具图集依据确认过的九种造型生成透明版本，再由 art.js 裁切、按笔触亮度重新着色。 |
| 声音 | 运行时用 Web Audio 振荡器合成。英语朗读使用 Web Speech API。 |

[固定版本元数据](https://registry.npmjs.org/@mediapipe/hands/0.4.1675469240) · [MediaPipe 上游项目](https://github.com/google-ai-edge/mediapipe) · [Apache License 2.0 全文](LICENSES/Apache-2.0.txt)
