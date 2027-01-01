# PRD: Invoke, a multi-session AI workspace

Dec 21, 2026 · @Arvind

## Overview

**Name:** Invoke. It’s a local app where one person runs many AI sessions side by side, each on whichever provider and model fits the task (Claude, OpenAI, Gemini or a local model), sees each one’s progress in a sidebar, and governs them all with shared rules, guards, context and connectors.

**Problem.** Today, parallel work with AI assistants means many windows or tabs, often across different apps for different models. Each session needs its context pasted again, has its own tool setup, and shows no progress unless you open it. You lose track of which session is waiting on you, and there is no way to apply one set of rules to all of them or to have one session hand work to another.

**Vision.** One window. On the left is every session, showing status and progress at a glance. In the middle is a simple chat. The setup lives at the workspace level and every session inherits it: rules, guards, context packs and MCP connectors. By default, every session is a simple chat. Only when a goal needs it do sessions share context, hand work to each other, or get an orchestrator that splits the goal and merges the results. A built-in Markdown reader shows the docs that sessions write. It works for an engineer running code tasks and for a non-tech teammate drafting content, with the same app and different templates.

**Any LLM, one interface.** The app is the harness, not the model. Each session picks a provider and model. Rules, guards, context, connectors, the sidebar and the doc reader all work the same way whatever model runs underneath. Claude sessions run on the Claude Agent SDK, so they get Claude Code’s full toolset. Every other provider runs on the app’s own agent loop, built on the Vercel AI SDK. The MVP is Claude-only on the Agent SDK, with Anthropic as the only provider; the universal engine and other providers come later. It runs locally for one user (Arvind) working on local files.

## Goals, non-goals and success metrics

**Goals**

1. Run 5 or more AI sessions in parallel from one window, with no window switching.
2. Let each session use any provider and model: Claude, OpenAI, Gemini, OpenRouter or a local model.
3. Show every session’s status and progress live in the sidebar.
4. Set up rules, guards, context and connectors once at the workspace level, so every session inherits them whatever its model.
5. Make it safe by default: risky actions are blocked or need one-click approval.
6. Keep sessions simple by default. Orchestration is opt-in, used only when a goal needs several sessions working together.
7. Let one session share its context or hand its work to another, even across different models, with no copy-pasting.
8. Let users read the docs that sessions generate inside the app, through a built-in Markdown reader.
9. Make it usable by non-tech users through templates and plain-language settings.

**Non-goals for v1**

- Multi-user hosting, login or team sharing
- Training, fine-tuning or hosting models ourselves
- A mobile app
- Billing or usage management beyond showing per-session cost
- Building a new agent runtime (we use the Agent SDK)

**Success metrics**

| Metric | Target |
| --- | --- |
| Concurrent sessions run without UI lag | 10 or more |
| Time from status change to sidebar update | Under 1 second |
| Time to start a new session from a template | Under 30 seconds |
| Context re-pasted by hand across sessions | None (packs cover it) |
| Guard-blocked actions that still ran | 0 |
| Non-tech user finishes a task with no help | Yes, in a hallway test with 3 people |

## Target users

v1 is built for one primary user, a backend engineer, and is shaped so a non-tech teammate can use it without help.

| Persona | Typical work | Needs most | Avoid |
| --- | --- | --- | --- |
| Engineer (primary) | Code changes, debugging, data queries, reviewing PRs, several tasks at once | Raw config access, MCP setup, bash and file tools with tight guards, orchestration | Hiding detail they need |
| Non-tech operator (marketing, ops) | Drafting copy, research, summarising docs, posting to Slack or ClickUp | Templates, plain-language guards, readable progress, approve or deny buttons | Logs, JSON, tool names |
| Lead or power user | Splitting a big goal across workers and reviewing their output | Orchestrator, handoffs, one place to see all results | Babysitting each session |

Both groups use the same app. Templates and a **Simple / Advanced** toggle decide how much detail each one sees.

## Core concepts

Everything hangs off two levels. The **workspace** holds shared setup, and each **session** inherits it and adds its own. Settings resolve like this: the workspace sets the floor, the session adds on top, and a session can tighten a rule but never loosen it.

| Concept | What it is | Set at | Example |
| --- | --- | --- | --- |
| Session | One AI worker: chat, goal, model, working folder, context, connectors, guards, progress. A plain chat by default | Session | “Fix Razorpay webhook retries” |
| Provider and model | The LLM a session runs on. Providers are added once with their API keys; each session picks a model | Workspace (providers), session (model) | Claude Sonnet for code, a cheaper model for summaries, a local model for private notes |
| Engine | What runs a session’s agent loop: the Claude Agent SDK for Claude models, the app’s own loop for every other provider | Set automatically by provider | Claude → Agent SDK; OpenAI, Gemini, local → universal loop |
| Template | A starting preset for a session (instructions, default model, guards, connectors, packs) | Workspace | Coder, Researcher, Writer, Analyst |
| Workspace rules | Instructions added to every session’s system prompt | Workspace | “Never touch production DBs”, “Reply in English” |
| Guard | A rule on an action: Block, Ask me or Allow | Workspace and session | Block `git push --force`; Ask me before any Slack post |
| Context pack | A reusable bundle of files, notes, links and instructions | Workspace, attached per session | “Habuild payments”, “Brand voice” |
| Shared context | Context taken from one session (chosen messages, files, or a generated summary) and given to another, either once or saved as a pack | Session to session | Send the research session’s findings to the writer session |
| Connector | An MCP server set up once, then switched on per session | Workspace, enabled per session | Slack, ClickUp, GitHub, BigQuery |
| Progress checklist | The steps the model plans and ticks off, shown in the sidebar | Session (written by the model) | 3 of 5 steps done |
| Handoff | Sending one session’s output into another as its next message | Session | Research → Writer |
| Orchestrator | Opt-in mode for a session: it can create, message, watch and merge other sessions | Session (switched on when needed) | “Ship pricing page” split into copy, design and code |
| Shared board | Notes every session can read and write | Workspace | Decisions, links, findings |
| Doc reader | Built-in extension that renders the Markdown files sessions write, beside the chat | Workspace (on for all sessions) | Read `docs/plan.md` while the session keeps working |

## Functional requirements

P0 items make up the MVP. P1 items follow in v1.1, which adds orchestration, and P2 items are for v2.

| ID | Area | Requirement | Priority |
| --- | --- | --- | --- |
| FR-1 | Sessions | Create, rename, archive and delete sessions | P0 · MVP |
| FR-2 | Sessions | Run sessions in parallel and independently; stop or resume any one | P0 · MVP |
| FR-3 | Sessions | Every session has a working folder on the local disk; file and shell tools stay inside it | P0 · MVP |
| FR-4 | Sessions | Sessions survive an app restart with full history and can be resumed | P0 · MVP |
| FR-5 | Sessions | Every session starts as a simple chat with no orchestration; orchestrator mode is switched on per session only when needed | P0 · MVP |
| FR-6 | Sessions | Fork a session into a new one with the same history | P2 · v2 |
| FR-7 | Models | Pick a Claude model per session; the workspace sets the default | P0 · MVP |
| FR-8 | Models | Add other providers with API keys: OpenAI, Google, OpenRouter, OpenAI-compatible endpoints and local models (after the MVP) | P2 · v2 |
| FR-9 | Models | Rules, guards, context packs, connectors, sharing and the doc reader work the same whatever the provider | P2 · v2 |
| FR-10 | Models | Show what each model supports (tools, images, context size) and warn before a session needs something its model lacks | P2 · v2 |
| FR-11 | Models | Switch a session’s model mid-session and keep its history | P1 · v1.1 |
| FR-12 | Models | Templates set a default model, e.g. a cheaper model for summaries | P1 · v1.1 |
| FR-13 | Sidebar | One card per session: name, model, status (Idle, Running, Needs you, Done, Error), current step | P0 · MVP |
| FR-14 | Sidebar | Progress bar driven by the session’s checklist (n of m steps) | P0 · MVP |
| FR-15 | Sidebar | Badge plus desktop notification when a session needs approval or an answer | P0 · MVP |
| FR-16 | Sidebar | Live cost and elapsed time per session | P1 · v1.1 |
| FR-17 | Sidebar | Pin, tag, group and filter sessions by status, tag or model | P1 · v1.1 |
| FR-18 | Chat | Streamed replies with markdown, code blocks and tables | P0 · MVP |
| FR-19 | Chat | Tool actions shown as collapsible cards in plain words (“Edited 2 files”, “Searched Slack”) | P0 · MVP |
| FR-20 | Chat | Interrupt a running session and redirect it mid-task | P0 · MVP |
| FR-21 | Chat | Attach files and images to a message | P1 · v1.1 |
| FR-22 | Rules | Workspace rules editor; rules go into every session’s system prompt | P0 · MVP |
| FR-23 | Rules | Extra instructions per session, on top of workspace rules | P0 · MVP |
| FR-24 | Guards | Block, Ask me or Allow on tools, shell command patterns, file paths and connectors | P0 · MVP |
| FR-25 | Guards | Approval card in chat and sidebar: Approve once, Allow for this session, Deny with a note | P0 · MVP |
| FR-26 | Guards | A session can tighten workspace guards but never loosen them | P0 · MVP |
| FR-27 | Guards | Budget caps per session: max cost, max turns, max run time | P1 · v1.1 |
| FR-28 | Guards | Audit log of every tool call and guard decision | P1 · v1.1 |
| FR-29 | Context | Create and edit context packs: files, notes, links, instructions | P0 · MVP |
| FR-30 | Context | Attach or detach packs per session, including mid-session | P0 · MVP |
| FR-31 | Context | No automatic shared memory: sessions share only when linked on purpose. A Connect session button links two sessions; the linked session can pull the other’s messages, files or a generated summary, shown with a link back to the source | P0 · MVP |
| FR-32 | Context | A line `/link-chat <session link>` in a prompt pulls that session’s context into the message | P1 · v1.1 |
| FR-33 | Context | Linked context: a pack one session keeps writing stays in sync in the sessions that use it | P2 · v2 |
| FR-34 | Connectors | Add MCP servers (stdio, HTTP, SSE) once at workspace level, secrets kept out of the UI | P0 · MVP |
| FR-35 | Connectors | Switch connectors on per session and show connection health | P0 · MVP |
| FR-36 | Orchestration | Handoff: send a message or a session’s last output to another session | P0 · MVP |
| FR-37 | Orchestration | Shared board that every session can read and write through a built-in tool | P1 · v1.1 |
| FR-38 | Orchestration | Opt-in orchestrator mode with tools to list, create, message and wait on sessions; you approve its plan before it spawns any | P1 · v1.1 |
| FR-39 | Orchestration | Orchestrator runs on its own within guards and budget, with no plan approval | P2 · v2 |
| FR-40 | Doc reader | Markdown reader pane beside the chat: browse a session’s .md files and read them rendered (headings, tables, code, links) | P0 · MVP |
| FR-41 | Doc reader | Open a file in the reader from a tool card (“Wrote docs/plan.md”) or from a Docs list per session | P0 · MVP |
| FR-42 | Doc reader | Reader refreshes live while a session is still writing the file | P1 · v1.1 |
| FR-43 | Doc reader | Send a doc from the reader to another session as shared context | P1 · v1.1 |
| FR-44 | Doc reader | Extension slot so more viewers (CSV, JSON, images, PDF) plug in the same way | P2 · v2 |
| FR-45 | Templates | Built-in templates (Coder, Researcher, Writer, Analyst) and save any session as a template | P0 · MVP |
| FR-46 | UX | Simple / Advanced toggle that hides or shows raw config, tool names and logs | P1 · v1.1 |
| FR-47 | UX | Keyboard shortcuts: new session, switch session (Ctrl/Cmd + 1–9), approve | P1 · v1.1 |
| FR-48 | Storage | Everything stored locally; API key read from env or OS keychain, never shown in the UI | P0 · MVP |
| FR-49 | Storage | Export a session transcript as Markdown | P2 · v2 |

## UX: layout and key flows

The app is one window with three panes. The sidebar answers “what needs me?”, the chat is where you work, and the right panel has two tabs for the selected session: Setup (checklist, context, connectors, guards) and Docs (the Markdown reader). The right panel collapses, and stays hidden by default in Simple mode.

*Diagram: One window: sessions on the left, chat in the middle, setup on the right (Main window wireframe · 3 panes)*

+ Invoke · + New session · Workspace settings
+ Webhook retries · Running · step 3 of 5
+ Pricing copy · Needs you · 1 approval
+ Churn analysis · Done · 5 of 5
+ Orchestrator · Waiting on 2 sessions
+ Pricing copy · Model: Sonnet 5.5 ▾ · Here are three headline options.
+ Draft 3 headline options
+ Used: brand voice pack, Slack search
+ Approval needed · Post the draft to #marketing on Slack?
  + Approve
  + Allow for session
  + Deny
+ Message this session…
+ Checklist
+ Read brief
+ Draft options
+ Get approval
+ Post to Slack
+ Context
+ Brand voice pack
+ Connectors
+ Slack, ClickUp
+ Guards
+ Slack post: Ask me
+ Shell: Block
+ Sidebar: status and progress · Chat: messages, tool cards, approvals · Session setup

The highlighted card and the approval in the chat are the same event. A session waiting on you stands out in the sidebar wherever you are.

**Key flows**

1. **Start a session.** New session → pick a template or start blank → give it a name and goal, and pick a model (the template suggests one) → adjust the folder, packs and connectors (the template fills these in) → Start. It begins as a simple chat, and the card appears in the sidebar as Running.
2. **Approve an action.** The session hits an Ask me guard → its card turns to Needs you and a desktop notification fires → open it and see the approval card → Approve once, Allow for this session, or Deny with a note → the session continues.
3. **Share context.** In session A, choose Share context → pick messages, files or Summarise this session → pick session B → choose Send once or Save as pack. Session B shows a “Context from A” card with a link back to A.
4. **Hand off work.** Open a message’s menu → Send to… → pick a session → it arrives there as a new message, linked back to its source.
5. **Read a generated doc.** A tool card says “Wrote docs/plan.md” → click it, or open the Docs tab → the file renders in the reader beside the chat and refreshes while the session keeps writing → optionally send it to another session as context.
6. **Orchestrate, only when needed (v1.1).** In any session, switch on Orchestrator mode, or start one from the Orchestrator template → it proposes a plan of child sessions, each with a template, goal and packs → you edit and approve → the children appear nested under it in the sidebar → it shares context with them, waits, reads their results, merges them and reports back.
7. **Change workspace setup.** Workspace settings has tabs for Rules, Guards, Context packs, Connectors and Templates → changes apply from the next turn in every session.

## Non-functional requirements

| Area | Requirement |
| --- | --- |
| Performance | 10 concurrent sessions with the sidebar updating in under 1 second; UI stays responsive while sessions stream |
| Isolation | One session crashing or hanging never affects the others; each runs in its own SDK query loop |
| Safety | Guards are enforced in the backend (SDK hooks and permission callback), never only in the UI; default for new sessions is Ask me on any write, shell or external post |
| Privacy | All data stays on the machine; nothing leaves except calls to the Claude API and the MCP servers you configure |
| Secrets | API key and connector tokens live in env or the OS keychain; never written to logs, transcripts or the browser |
| Reliability | State is saved after every event, so a crash loses at most the in-flight message; sessions resume through SDK session IDs |
| Usability | A non-tech user can start a session from a template and finish a task without opening Advanced |
| Observability | Per-session event log (messages, tool calls, guard decisions, cost) kept on disk and viewable in Advanced |
| Portability | Runs on macOS, Linux and Windows with Node 20+; one command to start |

## Technical architecture

A local Node server runs one agent loop per session and streams every event to a React UI over WebSocket. Claude models run on the Claude Agent SDK; every other provider runs on the app’s universal loop. Both engines emit the same event stream, so the UI never knows which one is underneath. Guards are enforced in the server, never only in the UI.

*Diagram: Every session, on any model, runs under the same rules and guards (System architecture · local server, 6 parts, 3 external targets)*

+ Web UI (React) · Sidebar, chat, approval cards, workspace settings
+ Local server (Node + TypeScript)
  + Session manager · Starts, stops, resumes · streams events to the UI
  + Config resolver · Workspace + session rules, · guards, packs, connectors
  + Local store · Sessions, transcripts, · config, audit log
  + Guard engine · Block or Allow, both engines · Ask me waits for you
  + Session engines · Claude: Agent SDK loop · Other LLMs: universal loop
  + Orchestrator tools · In-process MCP: create, · message, wait, shared board
+ Working folders · Files and shell, scoped · to each session
+ LLM providers · Claude, OpenAI, Gemini, · OpenRouter, local models
+ MCP servers · Slack, ClickUp, GitHub, · BigQuery and more
+ Web UI (React) ↔ Session manager: WebSocket: commands and events
+ Session manager → Config resolver
+ Local store → Config resolver
+ Config resolver → Session engines: options
+ Session engines ↔ Guard engine
+ Session engines ↔ Orchestrator tools
+ Guard engine → Session manager: approvals
+ Session engines → Working folders
+ Session engines → LLM providers
+ Session engines → MCP servers

The config resolver builds each session’s SDK options from workspace and session settings. Every tool call then passes through the guard engine before it runs.

**How each requirement maps to the Agent SDK**

| Capability | Claude engine (Agent SDK) | Universal engine (any other provider) |
| --- | --- | --- |
| Agent loop | One `query()` call per session | App’s own loop on the Vercel AI SDK (`streamText` with tools, multi-step) |
| Providers | Anthropic models | OpenAI, Google, OpenRouter, any OpenAI-compatible endpoint, local models via Ollama or LM Studio |
| Built-in tools | Claude Code’s toolset (files, shell, search, to-dos, subagents) | App-provided tools: read and write files, run shell, search, to-do list, all scoped to the working folder |
| Multi-turn and resume | Session ID from the init message, then `resume` | Transcript stored by the app and replayed as message history |
| Rules, instructions, context packs | Appended to the `claude_code` system prompt preset | Added to the system prompt the app builds |
| Connectors (MCP) | `mcpServers` option | `@ai-sdk/mcp` client (stdio, HTTP, SSE) turns MCP tools into AI SDK tools |
| Guards: Block and Allow | `PreToolUse` hooks; `allowedTools` / `disallowedTools` | Checked in the app’s tool executor before any tool runs |
| Guards: Ask me | `canUseTool` callback that waits for the UI | Same approval request, raised by the tool executor |
| Progress checklist | Mirrors Claude’s to-do tool calls | Mirrors the app’s to-do tool calls |
| Cost and status | Final `result` message (cost, usage, turns) | Token usage per step, priced from a per-model price table |
| Orchestrator, sharing, shared board | In-process MCP server (`createSdkMcpServer`) with `list_sessions`, `create_session`, `send_to_session`, `share_context`, `wait_for_session`, `board_read`/`board_write` | The same tools, registered as AI SDK tools |
| Simple by default | Orchestrator tools are added only when Orchestrator mode is on | Same |
| Budget caps | `maxTurns` plus a server-side watcher that aborts the loop | Step limit plus the same watcher |

Two more parts are shared by both engines. Context sharing copies the chosen messages or files from session A, or runs a short summary call on A’s model, then sends the result to B or saves it as a pack, so A and B can use different models. The Markdown reader watches each working folder for `.md` files, serves them read-only and scoped to that folder, and refreshes live; a viewer registry keyed by file type lets CSV, JSON or image viewers plug in later.

**Stack:** Node 20+ and TypeScript; Express and `ws` on the server; `@anthropic-ai/claude-agent-sdk` for Claude sessions; `ai` and `@ai-sdk/mcp` with provider packages for everything else; React and Vite on the web; SQLite for local storage; API keys from env or the OS keychain. One `npm start` launches the app on localhost.

## Release plan

The MVP delivers parallel simple sessions with guards, context sharing and the doc reader. Orchestration comes in v1.1, once the basics hold up with real users.

*Diagram: MVP ships simple, safe sessions; orchestration arrives in v1.1 (Release plan · 3 phases, 2 gates)*

+ MVP (v1.0) · from 21 Dec
  + Simple sessions, done safely
  + Parallel Claude sessions
  + Sidebar status and progress
  + Rules, guards, approvals
  + Context packs and sharing
  + MCP connectors
  + Markdown doc reader
  + Templates, Claude model picker
+ v1.1
  + Coordination when needed
  + Orchestrator mode, opt-in
  + Plan approval before spawning
  + Shared board
  + Budget caps and audit log
  + Live reader refresh
  + Simple / Advanced toggle
  + Switch model mid-session
+ v2
  + Autonomy and extensions
  + Autonomous orchestrator
  + Linked context packs
  + CSV, JSON, PDF viewers
  + Fork and export sessions
  + Any LLM: universal engine
  + Hosted team version (later)
+ Gate: Arvind runs 5 sessions · a day, one window, for a week
+ Gate: 10 sessions run in budget · with no guard misses

Each phase ships only after its gate passes. The MVP build starts 21 Dec 2026.

## Risks, assumptions and decisions

**Risks**

| Risk | Impact | Mitigation |
| --- | --- | --- |
| Cost runs away with many parallel sessions or an orchestrator spawning freely | High | Per-session and workspace budget caps; orchestrator needs plan approval in v1.1 |
| A guard gap lets a destructive command through | High | Default-deny for shell and writes in templates; guards enforced in the server on both engines; one shared test suite runs every guard pattern against both |
| Weaker models misuse tools or loop | Medium | Step limits, capability warnings per model, templates that suggest a model fit for the task |
| Two engines drift apart in behaviour | Medium | One event schema and one guard rule set; shared contract tests; new features ship on both or are marked per engine |
| Too many approval prompts and users click Approve on everything | Medium | “Allow for this session” option, sensible template defaults, grouped approvals |
| Agent SDK or AI SDK API changes | Medium | Pin versions; wrap each behind one engine module |
| UI is too technical for non-tech users | Medium | Simple mode by default, templates, hallway tests before v1.1 |
| Context packs grow too large for smaller models | Medium | Show pack size against the model’s context limit; load files on demand through a tool rather than inlining them |

**Assumptions**

- A single local user brings their own API keys for the providers they use.
- Claude sessions run on the Claude Agent SDK; every other provider runs on the app’s universal loop on the Vercel AI SDK, which supports MCP tools across providers.
- Any model used for agent work supports tool calling; chat-only models still work as plain chat sessions.
- The progress checklist comes from a to-do tool call on both engines.

**Decisions (21 Dec 2026)**

| Question | Decision |
| --- | --- |
| Day-one user | Arvind only; Simple mode stays P1 |
| Where the work happens | Local files; every session has a working folder |
| Sharing between sessions | No automatic shared memory. Sessions are linked on purpose, with a Connect session button or a session link in a prompt |
| Session link syntax | `/link-chat <session link>` at the start of a line in a prompt |
| Budget caps | Stay P1 |
| Product name | Invoke |
| MVP date | Build starts 21 Dec 2026 |
| Engine | Claude only, on the Agent SDK; the provider-agnostic engine comes later |
| MVP providers | Anthropic only |
| Providers after the MVP | 1. OpenAI (closest tool-calling parity) 2. Google Gemini 3. OpenRouter (many models behind one key) 4. Local models through any OpenAI-compatible endpoint (Ollama, LM Studio) |
