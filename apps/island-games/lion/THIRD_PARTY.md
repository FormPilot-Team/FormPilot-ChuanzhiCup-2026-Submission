# 体感狮阵 · 素材与第三方清单

接入平台后，识别组件统一换成平台自带的 MediaPipe Tasks Vision 0.10.35 和本机模型文件，运行时不联网；下面列出的是游戏单独运行时的依赖。

## 原创素材

场景、人物、狮头和开场图片，以及背景音乐，均为团队原创，声明见 [LICENSES/ORIGINAL-ASSETS.md](LICENSES/ORIGINAL-ASSETS.md)。鼓点和动作音效由 Web Audio 实时合成。页面使用系统字体，不含外部商用歌曲和字体文件。青狮形象、闽南建筑和狮阵氛围是文化视觉参考；路线、阵位和评分属于游戏创作，不作为武术教学的考证结论。

## 第三方组件

| 名称 | 固定版本 | 用途 | 许可 |
| --- | --- | --- | --- |
| [`@mediapipe/tasks-vision`](https://www.npmjs.com/package/@mediapipe/tasks-vision/v/0.10.14) | 0.10.14 | 浏览器姿态识别 | Apache-2.0，`LICENSES/Apache-2.0.txt`、`LICENSES/MediaPipe-LICENSE.txt` |
| [MediaPipe Pose Landmarker Lite](https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task) | float16/1 | 33 点姿态检测 | Apache-2.0 |
| Canvas 2D、Web Audio、MediaDevices、ES modules | 浏览器内置 | 渲染、音效、摄像头、模块加载 | 由浏览器提供 |
