# Invoke

Run many Claude sessions side by side in one window. Every session has its own chat, working folder, model and guards. A sidebar shows each session's status and progress, so you never switch windows to see what needs you.

MVP: local, single user, Claude only, on the Claude Agent SDK.

## Quick start

```bash
npm install
export ANTHROPIC_API_KEY=sk-ant-...
npm start            # builds the UI, then serves http://127.0.0.1:4317
```

Try it without an API key (simulated sessions, real guards, real files):

```bash
npm run start:mock
```

For development with hot reload, run `npm run dev` (or `npm run dev:mock`) and open http://localhost:5173.

**How it works:** a 5-minute code tour is in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). Run `npm run check` (type-check + tests) after changes.

Requires Node 20 or later. Data (sessions, settings, transcripts) lives in `~/.invoke/state.json`; set `INVOKE_HOME` to move it, and `PORT` to change the port.

## What you get

| Area | What it does |
| --- | --- |
| Sessions | Many Claude sessions in parallel, each in a required working folder, with a model picker. They survive restarts and resume with full history. |
| Sidebar | One card per session with status (Idle, Running, Needs you, Done, Error), current step, a checklist progress bar, cost and an approvals badge. Sessions that need you float to the top. Desktop notification when one needs you or finishes. |
| Chat | Streamed replies, tool actions as plain-language cards, Stop, and a hover action to hand a reply to another session. |
| Rules | Workspace rules go into every session; each session can add its own instructions. |
| Kits | Starting setups for a kind of work: Coding, Marketing, Research, Data analyst, Design, or your own. A kit bundles rules, skills, agents, hooks, connectors, knowledge, guards, model and mode. New sessions copy it; the Setup panel switches items on or off per session and marks kit items. |
| Skills | `SKILL.md`-style instructions Claude loads only when a task matches. Edit them in Settings → Skills or import from `~/.claude/skills` or any folder. Invoke writes each session's skills as a local plugin in `~/.invoke/plugins/`. |
| Agents | Subagents with their own instructions, tools, model and preloaded skills (code-reviewer, copy-editor, fact-checker, …). Guards apply to their tool calls. |
| Hooks | Shell commands run in the session folder before or after tools, on each message, at session start, or when Claude finishes. A failing hook can tell Claude, stop the action, or be ignored. |
| Knowledge | Notes plus files and folders. Claude searches them with a built-in `search_knowledge` tool instead of loading everything. |
| Guards | Block, Ask me or Allow on tools, shell commands and file paths. The strictest match wins, so a session can tighten workspace guards but never loosen them. Writes outside the working folder are always blocked. Ask me shows an approval card: Approve, Allow for session, or Deny with a note. |
| Connectors | MCP servers (stdio, HTTP, SSE) set up once, switched on per session, with connection status. |
| Sharing | Nothing is shared automatically. **Connect session** links two sessions, and linked sessions can read each other through a built-in tool. **Share context** sends a summary, the last reply or recent messages. A line `/link-chat <link>` in a prompt links that session and pulls its context into the message. |
| Doc reader | The Docs tab lists the Markdown files in the session's folder and renders them. It refreshes live as sessions write them. Open a file from any "Wrote … .md" card, or send a doc to another session. |
| Modes and limits | Per-session mode: Default (guards decide), Accept edits, or Plan first (read-only until you approve the plan Claude presents). Effort level, a USD budget that stops the session, max turns per message, and an option to load the folder's CLAUDE.md. |
| Context and usage | Context-window meter with a Compact button, tokens and cost per chat, and time / tokens / cost under every turn. Attach files by button, drag and drop, or paste. |
| Audit log | Every message, tool call, guard decision, approval and rewind goes to `~/.invoke/audit.jsonl`; the Activity tab shows it per session. |
| Checkpoints | Invoke saves each file before Claude's file tools change it. **Rewind files** on any of your messages puts them back (shell-command changes are not tracked). |
| Fork and export | **Fork** copies a session and its history into a new branch. Export a transcript as Markdown or JSON, as a download or into a folder you pick. |
| Queue | Messages sent while a session works are queued and run in order; remove them before they start. |
| Orchestrator | A session switched to orchestrator can list, create, message and read other sessions. You approve each create and send. |
| Compare models | **Compare models** on any of your messages reruns it in new sessions, one per model, side by side. |

### `/link-chat`

Click **Copy link** in a session's header to copy `/link-chat invoke://session/<id>`. Paste it on its own line in another session's message. A session name works too: `/link-chat Webhook retries`.

### Guard patterns

- **Tool**: tool name, `*` allowed, for example `Bash`, `Write`, `mcp__slack__*`.
- **Command**: text found in a Bash command, or a `/regex/`.
- **Path**: glob on file paths, for example `**/.env*` or `src/**`.

When no rule matches, reads and edits inside the folder are allowed, and every other tool asks first.

## Keyboard

- `Ctrl/Cmd + 1–9`: switch session
- `Ctrl/Cmd + Shift + N`: new session
- `Enter`: send; `Shift + Enter`: new line

## Layout

```
server/   Express + WebSocket server, session manager, guards, engines (Agent SDK and mock), doc watcher
shared/   Types shared by server and UI
web/      React + Vite UI
```

The server listens on 127.0.0.1 only. It rejects requests from other origins and other host names.

## Next (from the PRD)

- v1.1: shared board, Simple/Advanced toggle
- v2: provider-agnostic engine (OpenAI, then Gemini, OpenRouter, local models), linked packs, more viewers
