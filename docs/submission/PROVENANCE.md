# 来源与开发历史

## 这份代码从哪里来

国赛作品 V1.3.0 对应正式开发仓库的提交 `98a65304…`（完整编号见 [SUBMISSION_VERSION.json](../../SUBMISSION_VERSION.json)）。正式仓库还包含团队的其他项目，所以参赛仓库按作品范围逐个提交导出：

- **省赛部分**：四条分支、143 个真实开发提交，2026-11-17 公开。
- **国赛部分**：2026-11-17 之后的 135 个真实开发提交，接在省赛版 `submission` 之后。作者、日期、提交说明和先后顺序与正式仓库一致；只涉及其他项目或内部资料的改动没有导出；示范影片清单早期版本里的内部备注，统一换成了现在的说明。
- **参赛整理**：最后几个提交把作品整理成可以独立克隆、构建和运行的仓库，日期就是整理当天。

因为按路径导出，提交编号与正式仓库不同，对应关系在映射表里：[commit-map-v1.3.0.txt](commit-map-v1.3.0.txt)（国赛部分）、[commit-map.txt](commit-map.txt) 和 [publication-commit-map.txt](publication-commit-map.txt)（省赛部分）。

## 和 V1.3.0 有什么不同

[source-files.json](source-files.json) 列出每个文件的 Git 编号和来源。大部分文件与 V1.3.0 逐字节相同，改动过的文件都写了原因，主要有四类：

1. 自由提问只保留自建教练流程，去掉不参加本赛道的云端工作流适配。
2. 海岛游戏的源码随仓库提供，构建脚本改为读取仓库里的游戏。
3. 18 张展示图换成团队自绘的几何图形，见 [original-media-manifest.json](original-media-manifest.json)。
4. 说明文档按参赛仓库的内容重写。

核对命令：

```powershell
python scripts/submission/verify_baseline.py
```

## 其他说明

- 省赛公开前对历史做过的整理（邮箱、展示图、测试骨架）记录在 [PUBLICATION_REMEDIATION.md](PUBLICATION_REMEDIATION.md)。
- 素材来源与许可见 [ASSETS_AND_LICENSES.md](ASSETS_AND_LICENSES.md)。
- 部分提交信息中的“#数字”指正式开发仓库里的合并请求编号，在本仓库中没有对应页面。
