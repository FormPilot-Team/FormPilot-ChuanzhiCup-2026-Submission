# FormPilot MCP 服务

把 FormPilot 的教练能力按 [Model Context Protocol](https://modelcontextprotocol.io) 开放出来，任何支持 MCP 的 AI 客户端都能调用。
每个工具运行的就是产品自己的代码：同一个知识库、同一个决策模型和安全规则、同一条带核对的教练流程。

| 工具 | 做什么 |
| --- | --- |
| `search_knowledge` | 查功法、热身和训练常识，返回条目和出处 |
| `get_catalog` | 列出功法每一式、热身动作和岛上的游戏 |
| `explain_game` | 讲一个体感游戏怎么玩、会动到哪里 |
| `recommend_training` | 按目标、困难、部位推荐；给出分钟数就排成时间表；报告了疼痛或头晕会暂停推荐 |
| `ask_coach` | 走完整流程回答一个问题：安全检查 → 判断类型 → 查知识库 → 大模型 → 核对 |

工具都是只读的，也看不到训练记录：记录只在用户自己的浏览器里。

## 使用

```powershell
pnpm mcp:build
```

然后在 AI 客户端的 MCP 设置里加上（路径换成本机仓库的位置）：

```json
{
  "mcpServers": {
    "formpilot": { "command": "node", "args": ["<仓库>/apps/platform/dist-coach-flow/mcp-server.mjs"] }
  }
}
```

`ask_coach` 用的模型和教练服务相同，默认是本机 Ollama，换云端模型的环境变量见 [COACH_FLOW.md](COACH_FLOW.md)。
其他工具不需要模型。协议走标准输入输出，不开端口，不需要额外依赖。

代码：`server/mcp/`；测试：`tests/mcp-server.test.ts`。
