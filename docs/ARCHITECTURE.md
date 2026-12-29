# How Invoke works

A short tour for anyone reading the code for the first time.

## The big picture

```
Browser (React, web/)                   Server (Node, server/)                    Claude
─────────────────────                   ──────────────────────                    ──────
 Sidebar · Chat · Panel   ── HTTP ──▶   index.ts      routes /api/*
                          ◀── WS ───    sessions.ts   SessionManager: all state ──▶ engine.ts ──▶ Agent SDK
                                        guards.ts     allow / ask / block            (or MockEngine)
                                        store.ts      ~/.invoke/state.json
```

- **The server owns all state.** The browser never changes a session itself. It calls `POST/PATCH /api/...` and then waits for the server to send the new state over the WebSocket.
- **One WebSocket broadcasts everything.** On connect, the server sends a `snapshot`. After that it sends small events such as `session` (a session changed), `item` (a chat message changed) and `workspace`. They are defined as `ServerEvent` in `shared/types.ts`.
- **`shared/types.ts` is the contract.** Both sides import their types from it, so a change there is checked by the compiler on both sides.

## What happens when you send a message

1. **Send.** `Chat.tsx` sends `POST /api/sessions/:id/message`.
2. **Built-in commands.** `SessionManager.send` first checks for a built-in `/command` (`localCommand`) and answers it without calling the model. Otherwise it queues the message if the session is busy, or starts a turn.
3. **Build the prompt.** `start` expands `/link-chat` lines, shared context and command files or skills (`commands.ts`). Then it calls `runTurn`.
4. **Run the turn.** `runTurn` builds everything the turn needs and calls `engine.runTurn`:
   - the session's skills, written as a local plugin by `kitfiles.ts`;
   - its agents and hooks (`hooks.ts`);
   - its connectors;
   - a **guard** callback.
5. **Check each tool call.** Before every tool runs, the engine calls the guard:
   - `guards.ts` `evaluate` returns *allow*, *ask* or *block*.
   - *Ask* adds an approval card and waits for you.
   - For `ExitPlanMode`, the plan is saved first and the plan reviewers run (see below).
6. **Stream to the browser.** Engine events (text, tool start and end, usage, result) become chat items. Each change is pushed to the browser as it happens.
7. **End the turn.** A stats line is added, the audit log is written (`audit.ts`) and the next queued message starts.

## Plan mode and plan review

In plan mode, file writes are blocked until Claude calls `ExitPlanMode`.

When it does:

1. The plan is written to `<folder>/.claude/plans/`.
2. The session's plan reviewers run in parallel, read-only, inside the folder (`engine.review`).
3. If a reviewer raises concerns, Claude gets them back once to revise the plan.
4. You see one approval card with the plan and the reviewers' verdicts.

## Files at a glance

| File | What it does |
| --- | --- |
| `server/index.ts` | Express routes and the WebSocket. Thin: every route calls one `SessionManager` method. |
| `server/sessions.ts` | `SessionManager`: create, update and delete sessions, send messages, approvals, plan review, built-in `/commands`, and the `invoke` MCP tools (linked sessions, orchestrator). |
| `server/engine.ts` | The only file that talks to the Claude Agent SDK. `ClaudeEngine` is the real one; `MockEngine` simulates sessions for `npm run dev:mock`. |
| `server/guards.ts` | Turns workspace and session rules into allow, ask or block. Pure functions, unit-tested. |
| `server/commands.ts` | Finds `/commands` (files, skills, built-ins) and expands them into prompts. Unit-tested. |
| `server/library.ts` | Built-in skills, agents, hooks and kits, plus `upgradeWorkspace`, which adds new built-ins without touching ones you edited. |
| `server/store.ts` | Loads and saves `~/.invoke/state.json` (debounced). |
| `server/hooks.ts` | Runs user hooks (shell commands) on SDK events. |
| `server/kitfiles.ts` | Writes a session's skills as a plugin folder the SDK can load. |
| `server/checkpoints.ts` | Copies files before Claude edits them, so "Rewind files" can restore them. |
| `server/docs.ts`, `knowledge.ts`, `audit.ts`, `picker.ts` | Doc reader, knowledge search, audit log, and the native folder picker. |
| `web/src/App.tsx` | App shell: layout, resizable columns, keyboard shortcuts, global state from the WebSocket. |
| `web/src/api.ts` | `api()` fetch helper, WebSocket hook, formatting helpers. |
| `web/src/components/ui.tsx` | Shared building blocks: `Icon`, `Modal`, `Menu`, toasts, `confirmDialog` / `promptDialog`, `Markdown`. Use these before writing new ones. |
| `web/src/components/*` | One file per area: `Sidebar`, `Chat`, `RightPanel`, `NewSessionDialog`, `SettingsDialog`, `LibraryEditors`, `GuardEditor`, `Palette`. |
| `web/src/styles.css` | All styles. Colours and sizes are CSS variables at the top, with a light and a dark theme. |

## Where data lives

Everything is under `~/.invoke/`, or the folder set in `INVOKE_HOME`:

| Path | What it holds |
| --- | --- |
| `state.json` | Workspace settings and all sessions with their transcripts |
| `audit.jsonl` | One JSON line per event |
| `checkpoints/<session>/` | File copies used by "Rewind files" |
| `plugins/<session>/` | Generated skill plugins |
| `attachments/<session>/` | Files you attached |
