# 素材、数据与许可

团队原创的代码、美术、影片和文档目前没有声明开放许可证。仓库公开供大赛评审查阅，不等于授予任意使用或再分发的权利。第三方组件和素材遵循各自的许可。

## 仓库里的素材

| 素材 | 位置 | 来源 |
| --- | --- | --- |
| 数字人教练：六段基础动作、快筛短片、头像、四套功法封面 | `apps/platform/public/assets/coach/`、`assets/routines/digital-human/` | 团队制作：形象由 AI 绘图定稿，示范影片用 AI 动画工具生成，再由团队抠像、对齐时间轴、调色并剪成循环 |
| README 配图 | `docs/submission/images/` | 产品画面和团队制作的示意图 |
| 教练语音 284 条 | `apps/platform/public/assets/voice/companion/` | 团队写词，用开源语音模型 CosyVoice2 在本机合成 |
| 功法参考姿态 4 份 | `apps/platform/public/assets/routines/*.pose.json` | 从参考示范中提取的关键点坐标，用于示范调速和跟练比对，不含画面 |
| 动作参考姿态 6 份 | `apps/platform/public/assets/coach-*.pose.json` | 对团队生成的教练图片做姿态识别得到 |
| 首页光球影片、线条装饰、字标 | `apps/platform/public/web-v1/` | 负责人提供的设计素材，见该目录的 `ASSET_SOURCES.md` |
| 功法卡片、旧版游戏卡片等 18 张展示图 | 同上 | 团队用程序绘制的几何图形和粒子循环 |
| 海岛地图与岛上物件 | `apps/platform/public/web-v1/game/` | 团队用 AI 绘图工具生成并加工 |
| 九款海岛游戏的美术与声音 | `apps/island-games/` | 每款游戏的 `THIRD_PARTY.md` 写明来源；《万物归匣》的声音来自 OpenGameArt，CC0 |
| 赛车皮肤、模型与天空 | `apps/poseverse/assets/` | 海岛皮肤由团队用 AI 绘图制作；车辆与道路部件来自 Kenney，CC0；材质与天空来自 Poly Haven，CC0；其余模型由团队在 Blender 中制作，见 `assets/racing/ASSET_SOURCES.md` |

## 没有放进仓库的素材

| 素材 | 原因 |
| --- | --- |
| 四套功法的数字人影片，约 465 MB | 体积大；音轨来自功法教学配乐，不单独公开 |
| 四段功法参考视频及封面 | 第三方视频，版权归原作者；产品已改用团队的数字人示范 |
| 节奏同行的 35 首乐曲 | 音乐另有授权 |
| 赛车困难模式的赛道模型，59 MB | 体积大 |
| 早期的六段动作演示 | 已由数字人循环替换，只在部分测试里当作模拟摄像头画面 |

文件名、大小和 SHA-256 在 [assets-manifest/platform.json](../../assets-manifest/platform.json)。取得素材包后用 `scripts/submission/restore_media.py` 核对并放回。

## 第三方组件与模型

| 名称 | 许可 | 说明 |
| --- | --- | --- |
| MediaPipe Tasks Vision 与姿态、手部模型 | Apache-2.0 | 全文见 `third-party/mediapipe/` |
| React、Vite、Tailwind CSS、Phaser、Three.js 等 | MIT 等 | 按锁文件安装，完整清单见 [ENVIRONMENT.md](ENVIRONMENT.md) |
| Lucide 图标 | ISC | |
| GSAP（节奏同行） | GSAP 标准许可 | <https://gsap.com/standard-license> |
| ECDICT 词库、WordNet 例句（指尖单词探险） | MIT、WordNet License | 见该游戏的 `THIRD_PARTY.md` |
| react-remove-scroll-bar 2.3.8 | MIT | 安装包内缺少许可文件，已补在 `third-party/` |
| Qwen3-4B 指令版 | Apache-2.0 | 不随仓库分发，由使用者自行下载 |
| Ollama | MIT | 同上 |

## 数据

- 推荐模型的训练数据由规则化的虚拟画像和动作窗口组成；偏好标签由 AI 标注、项目负责人审阅。
- 测试使用程序合成的骨架，不含真人画面。
- 仓库里没有用户的训练记录、照片、录像或个人信息。
- 知识库条目写明出处与核对状态，见 `apps/platform/src/features/scoring/sources.ts`。
