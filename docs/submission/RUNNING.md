# 运行说明

先看[根 README](../../README.md)，版本、端口和变量见[环境配置说明](ENVIRONMENT.md)。以下命令都在仓库根目录执行。

## 1. 运行网页

```powershell
pnpm --dir apps/platform install --frozen-lockfile
pnpm --dir apps/platform competition:build
pnpm --dir apps/platform competition:preview
```

打开 http://localhost:4175/。第一次使用摄像头时，浏览器会问是否允许，选“允许”。

`competition:build` 启用训练推荐模型 M1/M2，普通 `build` 只用规则推荐。两种构建都会先整理海岛游戏，第一次大约一分钟。

开发时用 `pnpm --dir apps/platform dev`，地址是 http://localhost:5173/。`dev` 和 `build` 会写同一个游戏目录，不要同时启动。

## 2. 接上本机大模型

```powershell
ollama pull qwen3:4b-instruct-2507-q4_K_M
pnpm --dir apps/platform coach:serve
```

服务启动后会先把模型载入显存，第一次最长约 50 秒。页面上“AI 教练”的状态变成“本机回答”就可以提问了。模型标签的摘要应为 `0edcdef34593eac1aa2be9c7d06c432dcf81945adca5eca2f27662c18f168ba0`，可以用 `ollama list` 核对。

没有启动服务、没有装模型，或者模型回答没通过核对时，页面用规则和知识库回答，并写明来源。

### 换成云端模型

新建 `apps/platform/.env.coach.local`：

```text
COACH_MODEL_ORDER=cloud,local
COACH_CLOUD_BASE_URL=https://api.example.com/v1
COACH_CLOUD_MODEL=model-name
COACH_CLOUD_KEY=（只写在这个文件里）
```

重新运行 `coach:serve`。发往云端的只有问题、整理好的知识条目和用户授权的训练摘要，没有画面。

## 3. MCP 服务

```powershell
pnpm --dir apps/platform mcp:build
```

产物是 `apps/platform/dist-coach-flow/mcp-server.mjs`，客户端配置和工具说明见 [MCP](../../apps/platform/docs/ai-coach-agent/MCP.md)。

## 4. 放回完整素材（可选）

四套功法的数字人影片没有放进仓库。拿到素材包后：

```powershell
python scripts/submission/restore_media.py --source '<素材包 zip 或解压后的文件夹>'
python scripts/submission/restore_media.py --check
```

脚本按 [assets-manifest/platform.json](../../assets-manifest/platform.json) 里的 SHA-256 逐个核对后才复制，不联网。放好后重新 `competition:build`。

节奏同行的乐曲放回 `apps/island-games/rhythm/audio/`，赛道模型放回 `apps/poseverse/assets/racing/circuit/`，再构建一次即可。

## 5. 打包成一个 exe（可选）

Windows 上可以把网页、影片和教练服务打包成一个双击就用的程序，需要 Python 3.12、FFmpeg 和第 4 步的影片：

```powershell
cd apps/platform
python -I -B scripts/competition-package/build_package.py --out '<全新的输出目录>'
```

程序不安装、不解压、不联网，电脑上装有本机大模型时自动接上。使用说明在 `apps/platform/scripts/competition-package/docs/`。

## 6. 测试

```powershell
pnpm --dir apps/platform typecheck
pnpm --dir apps/platform lint
pnpm --dir apps/platform test
pnpm --dir apps/platform test:e2e
```

浏览器测试使用系统的 Edge，完整运行前要准备：

- 第 4 步的功法影片，跟练的用例靠它走时间；
- 环境变量 `FORMPILOT_TEST_FFMPEG`，指向带 libx264 的 FFmpeg，数字人合成的 12 项用它现场做测试片段；
- 两段早期动作演示（侧平举、交替提膝），动作工坊的个别用例拿它们当模拟摄像头画面，文件名和校验值在素材清单里。

用到第三方标准视频和节奏同行乐曲的 4 项，缺少文件时自动跳过。真实模型评测：先启动教练服务，再运行

```powershell
pnpm --dir apps/platform exec vitest run -c vitest.llm-eval.config.ts coach-flow
```

## 常见问题

- **摄像头打不开。** 确认浏览器允许了摄像头，没有别的程序占用。页面要用 `localhost` 或 `127.0.0.1` 打开。
- **识别不到人。** 站远一些，让头到脚都进入画面，光线从前面来。页面会提示缺了哪一部分。
- **端口被占用。** 关掉占用 4175 的程序再启动；换端口后，教练服务要在 `COACH_ORIGINS` 里加上新地址。
- **功法页提示示范暂时无法播放。** 影片没有放回来，见第 4 步。
- **节奏同行提示缺少游戏包。** 乐曲没有放回来，其余九款不受影响。
