# 让 AI 助手使用 Glitchsmith

在界面里点 **连接 AI**，复制配置。从源码运行时：

```json
{ "mcpServers": { "glitchsmith": { "command": "node", "args": ["/path/to/glitchsmith/mcp/main.ts"] } } }
```

然后对它说，例如：

> 用 Glitchsmith 检查 ~/Projects/my-game 这个游戏，先找两分钟，再把确定的错误修好并重新验证。

> 你先玩到第二关，再让机器人从那里继续找。

| 工具 | 作用 |
|---|---|
| `open_game`、`play` | 看画面、读文字和位置、操作；路上碰到的错误会自动记下 |
| `inspect` | 读取游戏的内部状态 |
| `hunt`、`hunt_status`、`stop_hunt` | 让机器人去玩；`from_here` 从助手所在的位置开始 |
| `list_bugs`、`get_bug` | 步骤、截图、代码位置、调用过程 |
| `go_to_bug` | 直接走到错误发生前的那一刻 |
| `retest` | 修好了吗？ |
| `set_rules` | 这个游戏里必须始终成立的规则 |
| `mark_bug` | 是故意的，不算错误 |

助手会把游戏截图、文字和部分代码发给它自己的 AI 服务。
