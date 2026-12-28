# Using Glitchsmith with an AI assistant

In the app, choose **Connect AI** and copy the configuration. From source:

```json
{ "mcpServers": { "glitchsmith": { "command": "node", "args": ["/path/to/glitchsmith/mcp/main.ts"] } } }
```

Then say, for example:

> Test the game in ~/Projects/my-game with Glitchsmith. Hunt for two minutes, then repair the certain bugs and check them again.

> Play to the second level, and let the robots hunt from there.

| Tool | What it does |
|---|---|
| `open_game`, `play` | See the screen, its words with their places, and act; bugs on the way are kept |
| `inspect` | Read the state of the game |
| `hunt`, `hunt_status`, `stop_hunt` | Robots play; `from_here` starts them where the assistant stands |
| `list_bugs`, `get_bug` | Steps, picture, place in the source, call stack |
| `go_to_bug` | Stand right before a bug, with the same dice |
| `retest` | Is it gone after the repair? |
| `set_rules` | What must always be true in this game |
| `mark_bug` | Intended, not a bug |

The assistant sends pictures and texts of the game and pieces of its code to its own service.
