// Types shared by the Invoke server and web UI.

export type GuardAction = 'block' | 'ask' | 'allow';
export type GuardKind = 'tool' | 'bash' | 'path';

/**
 * A guard rule.
 * - kind "tool": pattern is a tool name glob, e.g. "Write", "mcp__slack__*", "*".
 * - kind "bash": pattern is a substring or /regex/ matched against Bash commands.
 * - kind "path": pattern is a path glob matched against file paths used by tools.
 */
export interface GuardRule {
  id: string;
  kind: GuardKind;
  pattern: string;
  action: GuardAction;
  label?: string;
}

/** Knowledge: notes plus files or folders the session can read and search. Stored as "packs" for older data. */
export interface ContextPack {
  id: string;
  name: string;
  notes: string;
  /** Absolute paths of files or folders the session may read and search on demand. */
  files: string[];
}

/** A skill: instructions Claude loads only when the task calls for it, plus optional helper files. */
export interface SkillDef {
  id: string;
  /** Lowercase, hyphenated; the folder and SKILL.md name. */
  name: string;
  /** When to use it. Claude reads this to decide whether to load the skill. */
  description: string;
  body: string;
  files?: { path: string; content: string }[];
  builtin?: boolean;
}

/** A subagent Claude can hand work to, with its own prompt, tools and model. */
export interface AgentDef {
  id: string;
  name: string;
  description: string;
  prompt: string;
  /** Tool names it may use; empty means all of the session's tools. */
  tools?: string[];
  model?: string;
  /** Skill ids preloaded into the agent. */
  skillIds?: string[];
  builtin?: boolean;
}

export type HookEvent = 'SessionStart' | 'UserPromptSubmit' | 'PreToolUse' | 'PostToolUse' | 'Stop';

/** A shell command Invoke runs on an event in the session's folder. */
export interface HookDef {
  id: string;
  name: string;
  event: HookEvent;
  /** Tool name glob for tool events, e.g. "Write|Edit" is written as "Write,Edit" or "*". */
  matcher?: string;
  command: string;
  /** On a non-zero exit: tell Claude (feedback), stop the action (block), or do nothing. */
  onFail: 'feedback' | 'block' | 'ignore';
  timeoutSec?: number;
  builtin?: boolean;
}

/** A kit bundles rules, skills, agents, hooks, connectors, knowledge and guards for a kind of work. */
export interface Kit {
  id: string;
  name: string;
  description: string;
  instructions: string;
  model?: string;
  permissionMode?: PermissionMode;
  guards: GuardRule[];
  skillIds: string[];
  agentIds: string[];
  hookIds: string[];
  connectorIds: string[];
  packIds: string[];
  /** Connectors worth adding for this kind of work, shown as suggestions. */
  suggestedConnectors?: string[];
  /** Agents that review a plan before the user sees it. */
  planReviewerIds?: string[];
  /** Model the reviewers run on; defaults to the most capable one. */
  reviewModel?: string;
  builtin?: boolean;
}

export type ConnectorConfig =
  | { type: 'stdio'; command: string; args?: string[]; env?: Record<string, string> }
  | { type: 'http' | 'sse'; url: string; headers?: Record<string, string> };

export interface Connector {
  id: string;
  /** Server name as Claude sees it (tools appear as mcp__<name>__<tool>). */
  name: string;
  config: ConnectorConfig;
}

export interface Template {
  id: string;
  name: string;
  description: string;
  instructions: string;
  model?: string;
  guards: GuardRule[];
}

export interface Workspace {
  rules: string;
  guards: GuardRule[];
  packs: ContextPack[];
  connectors: Connector[];
  /** Replaced by kits; kept so older data loads. */
  templates: Template[];
  kits: Kit[];
  skills: SkillDef[];
  agents: AgentDef[];
  hooks: HookDef[];
  /** Built-in item ids the user removed, so upgrades do not add them back. */
  dismissed?: string[];
  /** Fingerprint of each built-in's text as last shipped (and kit guard patterns), so an unedited built-in can take newer wording. */
  shipped?: Record<string, string>;
  defaultModel: string;
}

export type SessionStatus = 'idle' | 'running' | 'needs_you' | 'done' | 'error';

export interface Todo {
  content: string;
  status: 'pending' | 'in_progress' | 'completed';
}

export interface ToolInfo {
  toolUseId: string;
  name: string;
  /** Plain-language one-liner, e.g. "Wrote docs/plan.md". */
  summary: string;
  input: unknown;
  status: 'running' | 'done' | 'error' | 'blocked';
  resultPreview?: string;
  /** Path of a Markdown file this tool wrote, relative to the session folder. */
  docPath?: string;
}

export interface TurnStats {
  durationMs: number;
  costUsd: number;
  tokens: number;
  turns: number;
}

export interface ChatItem {
  id: string;
  role: 'user' | 'assistant' | 'tool' | 'system' | 'context';
  text: string;
  tool?: ToolInfo;
  /** On the system item that closes a turn. */
  stats?: TurnStats;
  /** On user items: Invoke saved the files this turn changed, so they can be rewound. */
  checkpoint?: boolean;
  /** The reply to a "/" command Invoke answered itself; shown as a note, not sent to the model. */
  commandOutput?: boolean;
  /** For context items: where it came from. */
  sourceSessionId?: string;
  ts: number;
}

export interface Approval {
  id: string;
  toolName: string;
  summary: string;
  reason: string;
  input: unknown;
  createdAt: number;
  /** On plan approvals: where the plan was saved, relative to the session folder. */
  planPath?: string;
  reviews?: PlanReview[];
  /** The reviews are of the first draft; Claude revised the plan after them. */
  planRevised?: boolean;
  /** Asked because of a specific rule (a command, a path, the folder boundary), so "Allow for session" cannot answer it. */
  specific?: boolean;
}

/** A "/name" the composer offers: a command file from the folder or the user's home, or one of the session's skills. */
export interface SlashCommand {
  name: string;
  description: string;
  /** What to type after the name, from the file's argument-hint. */
  hint?: string;
  /** builtin: answered by Invoke. sdk: comes with the model's runtime, including prompts from connectors. */
  source: 'builtin' | 'sdk' | 'project' | 'user' | 'skill';
}

/** One reviewer's verdict on a plan. */
export interface PlanReview {
  reviewer: string;
  verdict: 'pass' | 'concerns' | 'error';
  notes: string;
}

export interface TokenUsage {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
}

/** How much the session may do without asking. Plan: read-only until you approve its plan. */
export type PermissionMode = 'default' | 'acceptEdits' | 'plan';
export type Effort = 'low' | 'medium' | 'high' | 'xhigh' | 'max';

export interface QueuedMessage { id: string; text: string; ts: number }

export interface Session {
  id: string;
  name: string;
  /** True while the name is a placeholder; the first message gives the session a title. */
  autoName?: boolean;
  folder: string;
  model: string;
  templateId?: string;
  kitId?: string;
  instructions: string;
  guards: GuardRule[];
  packIds: string[];
  connectorIds: string[];
  /** Missing on sessions made before kits. */
  skillIds?: string[];
  agentIds?: string[];
  hookIds?: string[];
  linkedSessionIds: string[];
  planReviewerIds?: string[];
  reviewModel?: string;
  /** "/" commands the runtime reported at the start of the last turn. */
  sdkCommands?: string[];
  /** The plan being worked on: where it is saved and what the reviewers said. Cleared when the user approves it. */
  planCycle?: { path: string; reviews?: PlanReview[]; revised?: boolean };
  status: SessionStatus;
  currentStep?: string;
  todos: Todo[];
  messages: ChatItem[];
  approvals: Approval[];
  /** Tool names the user allowed for the rest of this session. */
  sessionAllow: string[];
  /** Context shared in from other sessions, sent with the next prompt. */
  contextInbox: { sourceSessionId: string; text: string }[];
  connectorStatus: Record<string, string>;
  sdkSessionId?: string;
  costUsd: number;
  /** Tokens across every model call in this session, helper agents included. Missing on sessions made before tracking. */
  tokens?: TokenUsage;
  turns: number;
  /** Older sessions may miss these settings; read them with defaults. */
  permissionMode?: PermissionMode;
  effort?: Effort;
  /** Spend cap for the whole session, in USD. */
  budgetUsd?: number;
  /** Most agent turns one message may take. */
  maxTurns?: number;
  /** Load the folder's CLAUDE.md and .claude settings. */
  loadProjectSettings?: boolean;
  /** Can create, message and read other sessions (with your approval). */
  orchestrator?: boolean;
  /** Messages sent while the session was working; they run in order. */
  queue?: QueuedMessage[];
  /** Context window use after the last reply. */
  context?: { used: number; max: number };
  /** Set on a fork until its first message branches the conversation. */
  forkNext?: boolean;
  /** Running cost total the SDK last reported for this conversation, to count only new spend. */
  lastSdkCost?: number;
  error?: string;
  archived?: boolean;
  createdAt: number;
  updatedAt: number;
}

export type SessionMeta = Omit<Session, 'messages'>;

export type ServerEvent =
  | { type: 'snapshot'; workspace: Workspace; sessions: Session[]; mock: boolean; models: string[] }
  | { type: 'workspace'; workspace: Workspace }
  | { type: 'session'; session: SessionMeta }
  | { type: 'session_deleted'; sessionId: string }
  | { type: 'item'; sessionId: string; item: ChatItem }
  | { type: 'docs_changed'; sessionId: string; path: string };

/** Reviewers default to the most capable model. */
export const REVIEW_MODEL = 'claude-opus-5-5';
export const MODELS = ['claude-sonnet-5-5', 'claude-opus-5-5', 'claude-haiku-5-5', 'claude-fable-5-2'];
