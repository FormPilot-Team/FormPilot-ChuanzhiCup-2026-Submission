# Motion Asset

2026-12-25：此前缺少的 Shoulder Rotation、Lateral Raise、Step Jack 动作素材已经补齐，六个动作统一使用唐装数字人教练（D-021）。

- 循环母版：每个动作一段首尾相接的透明循环（1200×1080，30 fps），不在仓库中。
- 产品素材：`python scripts/coach/moves.py` 生成 `public/assets/coach/moves/`——示范视频、演示模式图片序列、竖版关键姿态图。
- 实测锚点：`python scripts/coach/anchors.py` 生成 `public/assets/coach-<动作>.pose.json`。

## 接入门

新素材只有在尺寸/构图一致、动作真实性、人物一致性、完整入镜和 canonical/anchor 安全均通过后，才可替换现有素材。左右两侧必须是各自独立、合理的真实姿态，不得镜像整个人物（衣襟、葫芦与竹叶会左右互换）。
