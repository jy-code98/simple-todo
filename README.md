# DevTodo

A developer-first to-do sidebar for [Orca](https://orca.so): workspace-grouped Markdown tasks with 3-state workflow status, one-click native Agent binding & launch, focused floating composer, and optional local Feishu task sync.

![The DevTodo panel](assets/cover.png)

## Install

In Orca, open **Settings → Plugins** and search for `devtodo`, or install directly from GitHub:

```sh
orca plugin install jy-code98/devtodo
```

## What's inside

- **Workspace-grouped single-page list**: tasks automatically group by Orca workspace (with a custom group name fallback, and ungrouped items pinned at the bottom). Collapse/expand groups, add tasks directly into a group with `+`, or jump straight to the workspace.
- **3-state workflow status**: switch cards between **待办 (To-do)**, **进行中 (Doing)**, and **已完成 (Done)** from the inline status pill. Launching an agent automatically moves a to-do into **进行中**.
- **Structured title + Markdown body**: cards show a prominent title with a 2-line collapsible Markdown preview (with clickable `- [ ]` task boxes and `/` slash formatting commands).
- **Focused floating composer**: press `+` or `Cmd/Ctrl + Alt + /` to open a floating sheet over a dimmed backdrop; secondary fields (initial status & tags) fold neatly under `+ 更多属性`.
- **Native Orca Chat & Terminal Agent workflow**:
  - Click `+ Agent` to bind any running native Chat (Antigravity, Codex, Claude Code, etc.) or terminal agent in one click—scoped to the task's workspace by default.
  - Or choose **新开 Agent 执行** to launch a new agent session with the task's title & body (with an inline missing-body prompt so you never send an empty instruction by accident).
  - Bound cards display a live status jump pill (`working` / `needs you` / `waiting` / `finished`) and click straight back to the terminal or workspace.
  - Binding or launching an agent on an ungrouped or `飞书任务` card automatically moves it into that workspace's group.
- **Always-on status bar entry**: shows open/overdue counts and opens the DevTodo sidebar in one click.
- **Optional local Feishu (`lark-cli`) task sync**:
  - Automatically detects if `lark-cli` is installed and logged in locally (`lark-cli auth status`); silently stays out of the way on machines without it.
  - Pulls your open Feishu tasks into the **`飞书任务`** group every 60 seconds (plus a manual sync button in the header), preserving any local workspace group, `进行中` status, priority, tags, or bound Agent.
  - Completing or reopening a Feishu-synced task in Orca writes the completion status back to Feishu (`+complete` / `+reopen`), while deleting locally records the guid so old tasks are never resurrected.
  - Click `飞书 ↗` on any synced card to jump straight to the original task in Feishu.

## Let coding agents add to-dos

Coding agents can add to-dos for you by appending Markdown lines to `~/.devtodo/inbox.md`.

- **Automatic (default)**: with **"Let agents add to-dos"** enabled in DevTodo settings, the plugin manages `~/.agents/skills/devtodo/SKILL.md` (and symlinks it into `~/.claude/skills/devtodo`).
- **Manual**: copy [`skills/devtodo`](skills/devtodo/SKILL.md) into your agent's skills directory, or use **Copy instructions for agents** in the panel's title menu.

## Settings

- **Text before a to-do sent to an agent**: optional prompt prefix prepended when launching an agent.
- **Mark a to-do done when its agent finishes**: auto-complete dispatched tasks after their agent finishes working.
- **Let agents add to-dos**: keep the `devtodo` agent skill installed.
- **Archive done to-dos after (days)**: automatically archive completed tasks after N days (`0` disables).
- **Remind me when a to-do is due**: desktop notifications for due and overdue tasks.
- **Sync Feishu tasks into Orca**: toggle optional `lark-cli` Feishu task pull & completion write-back.

## Permissions

DevTodo runs as a `trusted-worker` plugin so it can discover workspaces and native/terminal agents across local and paired Orca servers, launch agents, read `~/.devtodo/inbox.md`, manage the `devtodo` agent skill, and optionally run local `lark-cli` commands when installed.

## Credits & License

Forked from [csavur/simple-todo](https://github.com/csavur/simple-todo) by Celal Savur and extensively redesigned into **DevTodo**.

Licensed under the [MIT License](LICENSE).
