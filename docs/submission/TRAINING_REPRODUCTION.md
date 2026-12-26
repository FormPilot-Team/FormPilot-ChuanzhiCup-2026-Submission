# 模型训练与评测复现

运行网页直接使用仓库里的权重，不需要 Python，也不需要重新训练。下面的脚本用来核对训练过程和结果。

## 训练推荐模型 M1 / M2

脚本、特征提取、标签和冻结报告在 `apps/platform/scripts/decision-model/`，方法与结果见 [MODEL_REPORT](../../apps/platform/docs/ai-coach-agent/decision-model/MODEL_REPORT.md)。

```powershell
python -m venv .venv-training
.venv-training/Scripts/python -m pip install -r apps/platform/scripts/decision-model/requirements-training.txt
node scripts/submission/run_ts.mjs scripts/decision-model/cdm/export-window-features.ts
node scripts/submission/run_ts.mjs scripts/decision-model/cdm/export-ranking-matrix.ts
node scripts/submission/run_ts.mjs scripts/decision-model/cdm/evaluate-cdm.ts --out ../../../artifacts/cdm-evaluation
```

`run_ts.mjs` 会找到锁文件里安装的 TypeScript 运行器，不用写路径。训练步骤见 [CDM README](../../apps/platform/scripts/decision-model/cdm/README.md)，其中的 `node $VN` 用它代替。冻结测试集按约定只评一次，重跑请把结果写到新的目录。

## 动作世界模型

在 `apps/platform` 目录运行，`<lm>` 是关键点数据目录。训练计划、开发集和测试集结果在 `docs/engine/wm2-*.json`，说明见 [WORLD_MODEL_V2](../../apps/platform/docs/engine/WORLD_MODEL_V2.md)。

```powershell
node --experimental-transform-types --no-warnings --import ./scripts/engine/ts-resolve.mjs scripts/engine/wm2/train.mjs <lm> --write
node --experimental-transform-types --no-warnings --import ./scripts/engine/ts-resolve.mjs scripts/engine/wm2/bench.mjs <lm> --write
```

训练用的关键点来自参考示范和本机录制的片段，录制片段不随仓库提供。

## 训练中决策引擎

评测完全由程序模拟的学员完成，不需要额外数据，在 `apps/platform` 目录运行：

```powershell
node --experimental-transform-types scripts/adaptive-training/sim/evaluate.mjs --split dev
node --experimental-transform-types scripts/adaptive-training/sim/evaluate.mjs --split test
```

因人而异、一键反馈和手势三项的评测脚本在 `scripts/adaptive-training/` 的同名目录，结果在 `docs/adaptive-training/*.json`。

## 教练智能体

```powershell
pnpm --dir apps/platform coach:serve
pnpm --dir apps/platform exec vitest run -c vitest.llm-eval.config.ts coach-flow
```

30 道日常提问和 20 道功法题在 `apps/platform/tests/llm-eval/`。省赛版的历史评测汇总见 [HISTORICAL_MODEL_RESULTS.json](HISTORICAL_MODEL_RESULTS.json)。
