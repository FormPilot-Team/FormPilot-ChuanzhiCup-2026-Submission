# Coach Reference Pose 规格

## 1. 四层概念

### Canonical Target

教学动作的理想几何基准，用于制作教练资产、设计关键帧和比较动作方向。它不是用户必须逐帧命中的判定区间。

### User Acceptance Threshold

真实用户训练时的可接受范围。它考虑人体差异、摄像头视角、衣着和关键点抖动，因此必须比Canonical Target宽。运行时Rule Engine使用这一层。

### Coach Asset Acceptance

AI Coach图片发布前的视觉门槛。它通常比用户判定严格，用来保证教练展示的是标准动作。素材必须由真实Pose Landmarker检测后才能验收，不允许用CSS拉伸或旋转整张图片伪装修正。

### Detected Pose

Pose Landmarker从某张正式图片实际返回的关键点与置信度。它是观测结果，不是Canonical，也不能手工改成理想值。Debug中实线是Detected Pose，虚线才是Canonical Target。

## 2. Canonical Pose

| 动作/姿势 | Canonical Target |
|---|---|
| Lateral Raise START | shoulder 10°；elbow 170°；symmetry 0°；torsoLean 0° |
| Lateral Raise TOP | shoulder 90°；elbow 170°；symmetry 0°；torsoLean 0° |
| Step Jack CENTER | arm 10°；openRatio 1.0；torsoLean 0° |
| Step Jack LEFT_OPEN | arm 145°；arm difference 0°；openRatio 1.8；torsoLean 0° |
| Step Jack RIGHT_OPEN | 与LEFT_OPEN使用相同指标，并通过左右关键点交换与`x = 1 - x`严格镜像 |
| Squat STANDING | hipDrop 0；hipKneeSeparation 1.0；kneeSpreadRatio 1.0；kneeHeightDiff 0；torsoLean 0° |
| Squat BOTTOM | hipDrop 0.35（教学目标）；hipKneeSeparation 0；kneeWidth/shoulderWidth 1.40；ankleWidth/shoulderWidth 1.25；knee-ankle水平偏移 0.08；kneeHeightDiff 0；torsoLean 0° |
| Knee Raise CENTER | 双膝自然低于髋；torsoLean 0°；身体居中 |
| Knee Raise LEFT_TOP | leftKneeHeight 0；支撑腿稳定；torsoLean 0° |
| Knee Raise RIGHT_TOP | LEFT_TOP关键点交换并执行 `x=1-x` 的确定性镜像 |

源数据位于`src/features/referencePose/definitions.ts`。LEFT_OPEN与RIGHT_OPEN使用同一Canonical指标数组；右侧锚点可由`mirrorReferencePose()`确定性生成。

## 3. User Acceptance

### Lateral Raise TOP

- shoulder：80°–100°
- elbow：>=150°
- symmetry：<=15°
- torsoLean：<=10°

### Step Jack OPEN

- arm：>=130°
- arm difference：<=20°
- openRatio：>=1.60
- torsoLean：<=12°

### Squat BOTTOM

- hipDrop：>=0.30
- kneeSpreadRatio：>=0.75
- kneeHeightDiff：<=0.08
- torsoLean：<=10°

### Knee Raise TOP

- raised knee height：>=-0.10×torsoLength
- 左右 peak difference：<=0.12×torsoLength
- hip shift：<=0.20×shoulderWidth
- torsoLean：<=10°

这些值与动作配置中的Rule Engine阈值一致，不应为了让教练图片通过而收紧或放宽。静态图无法测量 standing baseline 上的 hipDrop，因此Coach资产层改用 hipKneeSeparation。

## 4. Coach Asset Acceptance与实测

2026-12-25 起，六个动作的教练形象统一为唐装数字人教练（D-021）。旧卡通教练的实测记录见 Git 历史与 `docs/phase*-validation.md`。

| 关键姿态（`public/assets/coach/moves/`） | Pose Landmarker实测 | 结论 |
|---|---|---|
| `shoulder-rotation.webp` | shoulder 91°/88°；elbow 179°/179°；confidence 0.955 | 引导动作，无门槛 |
| `overhead-raise.webp` | shoulder 174°/173°；elbow 175°/176°；confidence 0.935 | 通过TOP门槛 |
| `lateral-raise.webp` | shoulder 98°/96°；elbow 178°/178°；confidence 0.954 | 通过TOP门槛 |
| `step-jack.webp` | arm mean 146°；openRatio 2.8（约2倍肩宽）；confidence 0.957 | 通过OPEN门槛 |
| `squat.webp` | confidence 0.960；required visibility 0.951；kneeWidth/shoulderWidth 1.84；ankleWidth/shoulderWidth 1.04；hipKneeSeparation 0.06；kneeHeightDiff 0.00 | Detectability与Canonical Similarity均通过 |
| `knee-raise.webp` | confidence 0.920；required visibility 0.804；leftKneeHeight +0.28；rightKneeHeight -0.81；hip shift 0.11×肩宽 | Detectability与Canonical Similarity均通过 |

新教练头大、肩窄、裤子宽松，姿态模型给出的关节比例与真人不同，因此Coach资产层（只有这一层）按图上真实姿态重新定标：

- Lateral Raise：shoulder 85°–100°、elbow 160°–180°、左右肩差<=5°、torso<=5°。手臂水平时读数为96°–98°，因为髋点比肩点靠内，躯干参考线向内倾斜。
- Step Jack：arm 140°–150°、openRatio 1.7–3.4、torso<=5°。两髋点距离很近，两倍肩宽的步幅约等于三倍髋宽。
- Squat Detectability：pose confidence >=0.95、所有必需关键点visibility >=0.95、全身位于2%安全边界内、左右对应点visibility差 <=0.08。
- Squat Canonical Similarity：hipKneeSeparation -0.35–0.20、kneeWidth/shoulderWidth 0.90–1.95、ankleWidth/shoulderWidth 0.75–1.40、平均knee-ankle水平偏移/肩宽 <=0.45、kneeHeightDiff <=0.10、双腿长度差 <=0.12、躯干中心偏移 <=0.12、torso <=5°。肩点落在宽袖内侧、膝点落在宽裤外沿，图上约1.3倍肩宽的膝距会读成约1.8。
- Knee Raise Detectability：pose confidence >=0.90、必需关键点visibility >=0.80（抬起的大腿遮住髋部）。

`kneeSpreadRatio`仍只作诊断，并继续服务用户下限 `kneeSpreadRatio < 0.75`。以上改动不涉及任何用户阈值（User Acceptance、`*_V1`）。

## 5. Pose Anchor

- `public/assets/coach-<动作>.pose.json`（六个动作各一份）

锚点由 `python scripts/coach/anchors.py` 对正式图片实测生成，记录nose以及双侧shoulder、elbow、wrist、hip、knee、ankle，不是手工绘制的理想骨架。实时训练用的 Lite 模型在部分图上认不出这个形象，所以这里用 MediaPipe Pose Landmarker Full，把图片补成16:9后原图与镜像各测一次取平均。

Debug Mode中的`Show Coach Reference Skeleton`会读取这些JSON并在`object-fit: contain`坐标系中叠加两层：青色实线为正式资产真实检测到的Detected Pose，橙色虚线为内部Canonical Visual Reference。旁边分别显示`Detectable PASS/FAIL`与`Similarity PASS/FAIL`及失败检查。它们用于资产验收，不参与用户评分。

## 6. Demo数据链

普通`?demo=1`严格走：

`Demo Image → PoseDetector → PoseFilter → PoseNormalizer → FeatureExtractor → Rule Engine → PoseOverlay`

Overlay使用检测器返回的实际关键点，并根据图片原始宽高与`object-fit: cover`计算裁剪偏移。不得再把图片与无关的手工PoseFrame组合。

六个动作都使用数字人教练的真实图片序列（`src/features/coach/moves.ts`，每秒15张）：00为起始位，之后是去程各帧，回程倒序播放同一组图片；侧步开合与交替提膝左右两侧各有独立图片，不做整图镜像。每张图都进入同一个PoseDetector实例，由实测帧驱动状态机计次。

`fixture=synthetic`仅用于回归完整动态状态机；它不是普通Demo入口，也不用于视觉验收。

## 7. 资产处理规则

当教练素材不能满足Reference Pose时，必须重新生成素材或在后续阶段迁移到2D rig。禁止使用CSS旋转、拉伸、非等比缩放整张图片来硬修动作。本阶段不构建完整角色动画系统。
