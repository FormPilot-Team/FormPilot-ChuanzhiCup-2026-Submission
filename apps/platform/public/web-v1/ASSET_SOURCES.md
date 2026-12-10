# Web V1 素材来源（apps/platform/public/web-v1）

| 文件 | 来源 | 说明 |
| --- | --- | --- |
| `assets/coach-orb-loop.webm` | PR #54（`44fd623`）`docs/design/chuanzhi-web/formpilot-web/assets/coach-orb-loop.webm`，逐字节复制（git blob `91b4783`） | 用户于设计迭代提供的即梦光球 MP4（2026-11-08，编号 4984），设计侧去除白色背景、边缘羽化、循环衔接，导出 640 × 640 透明 VP9 WebM。用于 AI Coach 首屏光球与教练头像 |
| `assets/coach-orb-poster.png` | 同上 `assets/coach-orb-poster.png`（git blob `0457866`） | 同一用户视频的透明静态封面；加载前、减少动态效果、视频失败时显示 |
| 其余 `assets/`、`game/`、`formpilot-orb-bg.png` | PR #52 设计交付 `docs/design/chuanzhi-web/formpilot-web/` | 未替换 |

光球素材依据用户授权用于 FormPilot 团队演示与比赛作品；源素材未附第三方开源许可证，**不声明为 CC0、MIT 或其他开放许可证**。原始 MP4 不包含在仓库中。详见 PR #54 的 `ASSET_SOURCES.md`。

## 首页素材（#79）

| 文件 | 来源 |
| --- | --- |
| `formpilot-wordmark.png` | 用户提供的 `FormPilot-taichi-4800.png`，裁去白边并去除外部底色用于页面叠加 |
| `home-contour-frame.png`、`home-orb-contour.jpg` | 用户提供的参考线条与光球素材在本地设计稿中的装饰框和静态首屏画面 |
| `powder-blue-orb-loop.mp4` | 用户提供的「粉蓝光球-15秒循环」首页动画 |

以上素材用于 FormPilot 私有仓库的团队交付与预览。未附公开分发许可。
