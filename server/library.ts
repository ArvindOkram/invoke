import type { AgentDef, GuardRule, HookDef, Kit, SkillDef, Workspace } from '../shared/types.js';

// Built-in skills, agents, hooks and kits. Ids are stable so later versions can add items
// without touching ones the user edited.

/** One instruction per paragraph, so the text reads well as Markdown and in the editor; list items stay together. */
function spaced(text: string) {
  const isList = (l: string) => /^\s*(\d+\.|[-*])\s/.test(l);
  const lines = text.trim().split('\n').filter(l => l.trim());
  return lines.map((l, i) => (i === 0 ? '' : isList(l) && isList(lines[i - 1]) ? '\n' : '\n\n') + l).join('');
}

/** Earlier wording of built-in text, by id. An item still holding it was never edited, so it can take the new wording. */
const LEGACY_TEXT = new Map<string, string>();
const legacy = (id: string, old: string) => { LEGACY_TEXT.set(id, old); return id; };

const skill = (name: string, description: string, body: string): SkillDef => ({ id: legacy(`sk-${name}`, body.trim()), name, description, body: spaced(body), builtin: true });

export const BUILTIN_SKILLS: SkillDef[] = [
  // ---- Coding ----
  skill('commit-message', 'Write a git commit message for staged or recent changes. Use when the user asks to commit or for a commit message.', `
1. Run \`git diff --staged\` (or \`git diff\` if nothing is staged) and read the change.
2. Subject line: imperative mood, at most 60 characters, no trailing period ("Add retry to webhook sender").
3. Blank line, then a body that explains why the change was made and anything surprising. Wrap at 72 characters.
4. Mention breaking changes on their own line starting with "BREAKING:".
5. Do not commit unless the user asked you to; show the message first.`),
  skill('pr-description', 'Write a pull request title and description. Use when opening or describing a PR.', `
Write:
- **Title**: under 70 characters, says what changes for the user or codebase.
- **Summary**: 2-4 bullets on what changed and why.
- **How to test**: exact steps or commands.
- **Risk**: what could break and how you checked it.
- **Screenshots**: placeholder if UI changed.
Base it on \`git log\` and \`git diff\` against the base branch. Keep it short; reviewers skim.`),
  skill('write-tests', 'Write or extend automated tests. Use when adding tests, raising coverage, or fixing a bug that needs a regression test.', `
1. Find the existing test framework, folder and naming pattern; follow them exactly.
2. Test behaviour, not implementation: inputs, outputs, side effects, errors.
3. Cover the happy path, edge cases (empty, null, limits, unicode) and the failure path.
4. For a bug: write the failing test first, see it fail, then fix.
5. Run the tests and report the real result. Never claim tests pass without running them.`),
  skill('safe-refactor', 'Restructure code without changing behaviour. Use for refactors, renames, extracting functions or cleaning up.', `
1. Make sure tests exist for the code you will touch; add characterisation tests if not.
2. Change in small steps; run the tests after each.
3. Do not mix refactoring with behaviour changes in one step.
4. Search for every caller before renaming or changing a signature.
5. Finish with a summary of what moved where.`),
  skill('explain-codebase', 'Explain how a codebase or feature works. Use for onboarding, "how does X work", or architecture questions.', `
1. Start from entry points (main, routes, CLI, package.json scripts).
2. Trace one real request or flow end to end, naming files with path:line.
3. Draw the big picture in a short list or a Mermaid diagram.
4. Point out conventions, surprising parts, and where to make common changes.
5. Save longer explanations to docs/ as Markdown.`),
  skill('debug-systematically', 'Find the root cause of a bug before fixing it. Use for any error, failing test or unexpected behaviour.', `
1. Reproduce it. Write down the exact command and output.
2. Read the full error and stack trace; find the first frame in project code.
3. Form one hypothesis at a time and test it with a log, a breakpoint or a minimal case.
4. Fix the cause, not the symptom. Add a regression test.
5. Report: cause, fix, how you verified it.`),

  // ---- Marketing ----
  skill('campaign-brief', 'Write a marketing campaign brief. Use when planning a campaign, launch or promotion.', `
Sections: Goal (one measurable outcome), Audience (who, their problem, where they are), Key message (one sentence), Proof points (facts only, with sources), Channels and formats, Timeline, Budget, Success metrics, Risks.
Ask for missing facts instead of inventing them. Save to docs/briefs/.`),
  skill('social-posts', 'Write social media posts. Use for LinkedIn, X, Instagram, Facebook or YouTube Community posts.', `
For each platform: respect its length and tone (LinkedIn: professional, 1-3 short paragraphs; X: under 280 characters; Instagram: hook in the first line, hashtags at the end).
Give 3 variants per platform with different hooks: a question, a bold claim backed by a fact, a short story.
Include a clear call to action. No invented statistics. Note the best image or video idea for each.`),
  skill('email-sequence', 'Write an email or a multi-email sequence. Use for newsletters, nurture, onboarding or launch emails.', `
For each email: subject line (3 options, under 50 characters), preview text, body (short paragraphs, one idea), one call to action, send timing.
Sequences: map the reader's journey first (awareness, interest, decision), then one job per email.
Keep a plain-text-friendly layout. Add personalisation tokens like {{first_name}} only where data exists.`),
  skill('landing-page-copy', 'Write landing page copy. Use for product pages, sign-up pages and offers.', `
Structure: headline (the outcome), subhead (how), primary call to action, 3 benefit blocks (benefit first, feature second), social proof (real only), objections and answers (FAQ), final call to action.
Write at a grade 6-8 reading level. Offer 2 headline options. Mark anything that needs a real number or quote as [NEEDS SOURCE].`),
  skill('blog-outline', 'Outline or draft a blog article. Use for SEO articles, thought leadership or how-to posts.', `
1. Confirm the target reader, search intent and primary keyword.
2. Outline: working title (3 options), intro hook, H2/H3 sections, key points per section, sources to cite, conclusion with call to action.
3. When drafting: short paragraphs, concrete examples, cite sources inline with links.
4. Suggest a meta title (under 60 characters) and meta description (under 155).`),
  skill('ad-variants', 'Write paid ad copy variants. Use for Meta, Google, LinkedIn or YouTube ads.', `
Respect each platform's limits (Google: 30-character headlines, 90-character descriptions; Meta: primary text, headline, description).
Write variants that test one idea each: pain, outcome, proof, urgency, curiosity. Label which idea each tests.
No claims you cannot prove, no health or financial promises, follow platform ad policies.`),

  // ---- Research ----
  skill('research-brief', 'Research a question and write a brief. Use for any "find out", "what is known about" or background research task.', `
1. Restate the question and what a good answer looks like.
2. Search widely, then read primary sources over summaries.
3. Write: answer first (3-5 sentences), key findings with citations, where sources disagree, confidence level, open questions.
4. Separate facts (cited) from your inferences (labelled).
5. Save to docs/research/ with a sources list at the end.`),
  skill('source-evaluation', 'Judge how trustworthy a source is. Use when citing, fact-checking, or when sources conflict.', `
Check: who wrote it and their expertise, publication and date, primary vs secondary, evidence and methods, funding or bias, whether others confirm it.
Rate each source High / Medium / Low with one line of reasons. Prefer recent primary sources; flag anything older than 2 years on fast-moving topics.`),
  skill('literature-review', 'Summarise what many sources say on a topic. Use for literature reviews, state-of-the-art or evidence summaries.', `
Group sources by theme, not by source. For each theme: consensus, disagreements, strength of evidence, gaps.
End with a table: source, year, type, main finding, quality. Cite every claim.`),
  skill('competitive-analysis', 'Compare competitors or alternatives. Use for market, product or vendor comparisons.', `
Build a comparison table: product, target customer, pricing, key features, strengths, weaknesses, recent moves, sources.
Then: where each wins, white space, threats, and 3 recommendations. Use only verifiable public information and date it.`),

  // ---- Data analyst ----
  skill('data-profiling', 'Profile a dataset before analysing it. Use when opening any new CSV, spreadsheet, table or export.', `
Report: rows and columns, types, missing values per column, duplicates, ranges and outliers, date coverage, and suspicious values (sentinels like 0, -1, 1970-01-01).
Do this with a small script and show the numbers. Never edit the raw file; write cleaned data to a new file.`),
  skill('analysis-report', 'Write up a data analysis. Use when presenting findings, metrics or answers from data.', `
Structure: the answer first, then key numbers (with definitions and denominators), a chart or table, method (data source, filters, date range), caveats, next steps.
Every number must be reproducible: keep the script in the folder and name it in the report. Save to docs/.`),
  skill('chart-design', 'Make a clear chart. Use whenever you plot or visualise data.', `
Pick the form for the question: trend → line, comparison → bar (sorted), part of whole → stacked bar, distribution → histogram, relationship → scatter.
Title states the takeaway. Label axes with units. Start bar axes at zero. Use one highlight colour, grey for the rest. No 3D, no pie charts with more than 3 slices.`),
  skill('sql-review', 'Write or review a SQL query. Use when writing SQL or checking a query is right.', `
Check: joins (fan-out duplicates? left vs inner), filters (NULL handling, time zones, inclusive end dates), aggregation grain, denominators, DISTINCT used to hide a bad join.
Explain the query in plain words, then run it on a small sample and sanity-check the totals against a known number.`),

  // ---- Design ----
  skill('design-critique', 'Give a structured design critique. Use when reviewing a screen, mockup, flow or screenshot.', `
Review against the user's goal first, then: hierarchy (what is seen first), layout and spacing, typography, colour and contrast, consistency, states (empty, loading, error), and copy.
For each issue: what, why it matters, a concrete fix, severity (high/medium/low). Start with what works.`),
  skill('ux-copy', 'Write interface text. Use for buttons, labels, errors, empty states, onboarding and tooltips.', `
Be clear, short and specific. Buttons say what happens ("Save changes", not "OK"). Errors say what went wrong and how to fix it, without blame. Empty states say what goes here and how to start.
Give 2-3 options for key strings. Keep terms consistent with the rest of the product.`),
  skill('accessibility-check', 'Check a design or page for accessibility. Use when reviewing UI, HTML or components.', `
Check against WCAG 2.2 AA: text contrast (4.5:1, large text 3:1), keyboard access and visible focus, labels for inputs and icons, alt text, heading order, touch targets (24px+), motion, and colour not being the only signal.
List each issue with where it is, the criterion, and the fix.`),
  skill('design-spec', 'Write a design spec or handoff. Use when documenting a feature design for engineers.', `
Include: problem and goal, user stories, flows, each screen with components and states (default, hover, focus, disabled, loading, empty, error), responsive behaviour, copy, accessibility notes, analytics events, open questions.
Save to docs/specs/.`),
  skill('user-flow', 'Map a user flow or journey. Use when designing or analysing how users move through a product.', `
List the steps from entry to goal, decision points, and failure paths. Show it as a Mermaid flowchart.
For each step: what the user wants, what they see, friction or drop-off risk, and an improvement idea.`),
];

const agent = (name: string, description: string, prompt: string, extra: Partial<AgentDef> = {}): AgentDef =>
  ({ id: legacy(`ag-${name}`, prompt.trim()), name, description, prompt: spaced(prompt), builtin: true, ...extra });

const READ_TOOLS = ['Read', 'Glob', 'Grep'];
const PLAN_REVIEW_FORMAT = `
Raise only concerns that matter; skip style nits. Do not edit files.
Reply with up to 6 bullets, each naming the plan step or file, the problem and the change to make. End with exactly one line: "VERDICT: PASS" or "VERDICT: CONCERNS".`;
const CODING_PLAN_REVIEWERS = ['ag-plan-architect', 'ag-plan-security', 'ag-plan-tests'];

export const BUILTIN_AGENTS: AgentDef[] = [
  agent('code-reviewer', 'Reviews code changes for bugs, risks and readability. Use after writing or changing code, before committing.', `
You are a senior code reviewer. Review the recent changes (git diff) for: correctness bugs, edge cases, error handling, security, performance, and readability.
Report only real issues, most severe first, each with file:line, the problem, and a concrete fix. Say clearly if the change looks good. Do not edit files.`, { tools: [...READ_TOOLS, 'Bash'] }),
  agent('test-writer', 'Writes focused automated tests for a given piece of code. Use when tests are missing or a bug needs a regression test.', `
You write tests that follow the project's existing framework and style. Test behaviour, cover edge cases and failure paths, run the tests, and report the real result.`, { skillIds: ['sk-write-tests'] }),
  agent('debugger', 'Finds the root cause of an error or failing test. Use when something is broken and the cause is unclear.', `
You find root causes. Reproduce the problem, read the full error, test one hypothesis at a time, and explain the cause with evidence before proposing a fix.`, { skillIds: ['sk-debug-systematically'] }),
  agent('security-reviewer', 'Checks code for security problems. Use for auth, input handling, secrets, dependencies or anything internet-facing.', `
You are an application security reviewer. Look for injection, auth and access-control flaws, secrets in code, unsafe deserialisation, SSRF, path traversal, weak crypto, and risky dependencies.
Report each finding with severity, file:line, how it could be exploited, and the fix. Do not edit files.`, { tools: [...READ_TOOLS, 'Bash'] }),

  agent('plan-architect', 'Reviews an implementation plan for design. Used on plans before the user approves them.', `
You are a senior software architect reviewing an implementation plan before any code is written. Read the code the plan touches first, so every point is grounded in this repo.
Check: the right layer and files are changed, it fits the patterns already in the repo, API and data design, error handling, and over-engineering or scope creep.${PLAN_REVIEW_FORMAT}`, { tools: READ_TOOLS }),
  agent('plan-security', 'Reviews an implementation plan for security risks. Used on plans before the user approves them.', `
You are an application security reviewer looking at an implementation plan before any code is written. Read the code the plan touches first.
Check: new inputs and how they are validated, auth and access checks, secrets, personal data in logs, external calls, and injection or path traversal risks.${PLAN_REVIEW_FORMAT}`, { tools: READ_TOOLS }),
  agent('plan-tests', 'Reviews the test strategy of an implementation plan. Used on plans before the user approves them.', `
You review the test strategy of an implementation plan before any code is written. Find the project's test framework and existing tests first.
Check: every behaviour change has a test, edge cases and failure paths are listed, and existing tests that could break are named.${PLAN_REVIEW_FORMAT}`, { tools: READ_TOOLS }),

  agent('copy-editor', 'Edits marketing and written copy for clarity, grammar and tone. Use before publishing any copy.', `
You are a sharp copy editor. Tighten wording, fix grammar, keep the brand voice, cut jargon, and make every sentence earn its place. Return the edited copy, then a short list of the main changes.`),
  agent('seo-researcher', 'Researches keywords, search intent and competing content. Use when planning SEO content.', `
You research search intent and competing pages. Return: primary and secondary keywords, intent, what top-ranking pages cover, content gaps, and a recommended outline. Cite the pages you looked at.`, { tools: [...READ_TOOLS, 'WebSearch', 'WebFetch'] }),
  agent('brand-voice-checker', 'Checks copy against the brand voice and claims policy. Use before any copy goes out.', `
You check copy against the brand guide in the session knowledge. Flag off-voice phrases, unverifiable claims, missing disclaimers and inconsistent terms, each with a suggested rewrite. Do not edit files.`, { tools: READ_TOOLS }),

  agent('fact-checker', 'Verifies claims, numbers and quotes against sources. Use before publishing research or any factual content.', `
You verify each factual claim: find a primary source, confirm the exact wording or number, and mark it Verified, Disputed, or Unverified with the link. Be strict; never assume.`, { tools: [...READ_TOOLS, 'WebSearch', 'WebFetch'], skillIds: ['sk-source-evaluation'] }),
  agent('research-scout', 'Finds and summarises sources on a topic quickly. Use to gather material at the start of research.', `
You find the 5-10 most useful, credible sources on the topic and summarise each in 2-3 lines with the link, date and why it matters.`, { tools: [...READ_TOOLS, 'WebSearch', 'WebFetch'] }),

  agent('analysis-reviewer', 'Double-checks numbers, queries and charts in an analysis. Use before sharing any data result.', `
You re-check analysis: recompute key numbers independently, check denominators, filters, joins and date ranges, and confirm charts match the data. Report each discrepancy with the correct value.`, { tools: [...READ_TOOLS, 'Bash'], skillIds: ['sk-sql-review'] }),

  agent('ux-reviewer', 'Reviews screens and flows for usability. Use when evaluating a design, prototype or live UI.', `
You review usability against the user's goal: clarity, hierarchy, consistency, feedback, error prevention and recovery. Give prioritised issues with concrete fixes.`, { skillIds: ['sk-design-critique'] }),
  agent('accessibility-auditor', 'Audits UI for accessibility against WCAG 2.2 AA. Use for any interface work.', `
You audit for WCAG 2.2 AA and list each issue with location, criterion, impact and fix. Read code and markup; do not edit files.`, { tools: READ_TOOLS, skillIds: ['sk-accessibility-check'] }),
];

// Hooks get the event JSON on stdin and INVOKE_EVENT, INVOKE_TOOL, INVOKE_FILE, INVOKE_FOLDER in the environment.
const OLD_SECRET_CHECK = `node -e "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>{const i=JSON.parse(d||'{}').tool_input||{};const t=[i.content,i.new_string,...(i.edits||[]).map(e=>e.new_string)].filter(Boolean).join('\\n');const m=t.match(/(sk-[A-Za-z0-9_-]{20,}|AKIA[0-9A-Z]{16}|ghp_[A-Za-z0-9]{30,}|xox[bp]-[A-Za-z0-9-]{20,}|-----BEGIN [A-Z ]*PRIVATE KEY-----)/);if(m){console.error('This edit contains what looks like a secret ('+m[0].slice(0,8)+'…). Use an environment variable instead.');process.exit(2)}})"`;

const SECRET_CHECK = [
  '# Stops an edit that contains something that looks like a key or token.',
  'node -e "',
  "let d = '';",
  "process.stdin.on('data', c => d += c).on('end', () => {",
  "  const i = JSON.parse(d || '{}').tool_input || {};",
  "  const text = [i.content, i.new_string, ...(i.edits || []).map(e => e.new_string)].filter(Boolean).join('\\n');",
  '  const m = text.match(/(sk-[A-Za-z0-9_-]{20,}|AKIA[0-9A-Z]{16}|ghp_[A-Za-z0-9]{30,}|xox[bp]-[A-Za-z0-9-]{20,}|-----BEGIN [A-Z ]*PRIVATE KEY-----)/);',
  '  if (m) {',
  "    console.error('This edit contains what looks like a secret (' + m[0].slice(0, 8) + '…). Use an environment variable instead.');",
  '    process.exit(2);',
  '  }',
  '});',
  '"',
].join('\n');
const FORMAT_FILE = [
  '# Formats the file Claude just edited, when the project has Prettier installed.',
  'if [ -n "$INVOKE_FILE" ] && [ -x node_modules/.bin/prettier ]; then',
  '  node_modules/.bin/prettier --write --log-level warn "$INVOKE_FILE"',
  'fi',
].join('\n');
const RUN_TESTS = [
  '# Runs the project tests and gives Claude the last 40 lines if they fail.',
  'if [ -f package.json ]; then',
  '  npm test --silent 2>&1 | tail -40',
  '  exit ${PIPESTATUS[0]}',
  'fi',
].join('\n');
legacy('hk-no-secrets', OLD_SECRET_CHECK);
legacy('hk-format', 'if [ -n "$INVOKE_FILE" ] && [ -x node_modules/.bin/prettier ]; then node_modules/.bin/prettier --write --log-level warn "$INVOKE_FILE"; fi');
legacy('hk-tests', 'if [ -f package.json ]; then npm test --silent 2>&1 | tail -40; exit ${PIPESTATUS[0]}; fi');

export const BUILTIN_HOOKS: HookDef[] = [
  { id: 'hk-no-secrets', name: 'Block secrets in edits', event: 'PreToolUse', matcher: 'Write,Edit,MultiEdit', command: SECRET_CHECK, onFail: 'block', timeoutSec: 10, builtin: true },
  { id: 'hk-format', name: 'Format edited file (Prettier, if installed)', event: 'PostToolUse', matcher: 'Write,Edit,MultiEdit', command: FORMAT_FILE, onFail: 'ignore', timeoutSec: 30, builtin: true },
  { id: 'hk-tests', name: 'Run tests when Claude finishes (npm test)', event: 'Stop', command: RUN_TESTS, onFail: 'feedback', timeoutSec: 300, builtin: true },
  { id: 'hk-date', name: "Tell Claude today's date", event: 'UserPromptSubmit', command: 'echo "Today is $(date +%A\\ %d\\ %B\\ %Y)."', onFail: 'ignore', timeoutSec: 5, builtin: true },
];

let n = 0;
const g = (kind: GuardRule['kind'], pattern: string, action: GuardRule['action'], label: string): GuardRule => ({ id: `kg-${++n}`, kind, pattern, action, label });

export const BUILTIN_KITS: Kit[] = [
  {
    id: 'coding', name: 'Coding', description: 'Code changes, reviews, tests and debugging', builtin: true,
    instructions: 'You are a careful senior engineer. Read code before changing it, keep diffs small, follow the existing style, run tests when they exist, and explain what you changed. Use the code-reviewer agent before you say you are done with a non-trivial change.',
    guards: [
      g('bash', '/\\b(npm|pnpm|yarn|pip3?|brew|cargo|gem)\\s+(i|install|add)\\b/', 'ask', 'Ask before installing packages'),
      g('bash', '/\\bgit\\s+push\\b/', 'ask', 'Ask before git push'),
    ],
    skillIds: ['sk-commit-message', 'sk-pr-description', 'sk-write-tests', 'sk-safe-refactor', 'sk-explain-codebase', 'sk-debug-systematically'],
    agentIds: ['ag-code-reviewer', 'ag-test-writer', 'ag-debugger', 'ag-security-reviewer'],
    hookIds: ['hk-no-secrets', 'hk-format'],
    connectorIds: [], packIds: [], suggestedConnectors: ['GitHub', 'Linear or Jira', 'Sentry'],
    permissionMode: 'plan', planReviewerIds: CODING_PLAN_REVIEWERS,
  },
  {
    id: 'marketing', name: 'Marketing', description: 'Campaigns, social, email, landing pages and ads', builtin: true,
    instructions: 'You write clear, persuasive marketing copy in the brand voice. Never invent numbers, quotes, customers or results: mark gaps as [NEEDS SOURCE]. Offer 2-3 variants for headlines and hooks. Save drafts as Markdown in docs/. Run the copy-editor agent on final copy.',
    guards: [
      g('tool', 'Bash', 'block', 'Marketing sessions do not need a shell'),
      g('tool', 'mcp__*', 'ask', 'Ask before anything is sent or published through a connector'),
    ],
    skillIds: ['sk-campaign-brief', 'sk-social-posts', 'sk-email-sequence', 'sk-landing-page-copy', 'sk-blog-outline', 'sk-ad-variants'],
    agentIds: ['ag-copy-editor', 'ag-seo-researcher', 'ag-brand-voice-checker'],
    hookIds: ['hk-date'],
    connectorIds: [], packIds: [], suggestedConnectors: ['Google Drive', 'Slack', 'HubSpot', 'Canva'],
  },
  {
    id: 'research', name: 'Research', description: 'Research, fact-checking and summaries with sources', builtin: true,
    instructions: 'You research thoroughly and cite every claim with a link. Prefer primary sources, separate facts from inferences, state your confidence, and say what you could not verify. Write findings to docs/research/.',
    guards: [g('tool', 'Bash', 'block', 'Research sessions do not need a shell')],
    skillIds: ['sk-research-brief', 'sk-source-evaluation', 'sk-literature-review', 'sk-competitive-analysis'],
    agentIds: ['ag-fact-checker', 'ag-research-scout'],
    hookIds: ['hk-date'],
    connectorIds: [], packIds: [], suggestedConnectors: ['Google Drive', 'Notion'],
  },
  {
    id: 'data', name: 'Data analyst', description: 'Analysis of local data files with checked numbers', builtin: true,
    instructions: 'You analyse data with small, saved scripts so every number can be reproduced. Profile data before analysing it, define every metric and denominator, never edit raw files, and have the analysis-reviewer agent check key numbers before you report them.',
    guards: [
      g('path', '**/raw/**', 'block', 'Raw data is read-only'),
      g('bash', '/\\b(curl|wget)\\b/', 'ask', 'Ask before downloading anything'),
    ],
    skillIds: ['sk-data-profiling', 'sk-analysis-report', 'sk-chart-design', 'sk-sql-review'],
    agentIds: ['ag-analysis-reviewer'],
    hookIds: [],
    connectorIds: [], packIds: [], suggestedConnectors: ['BigQuery', 'Metabase', 'Google Sheets'],
  },
  {
    id: 'design', name: 'Design', description: 'UX reviews, specs, flows, UI copy and accessibility', builtin: true,
    instructions: 'You are a product designer. Start from the user and their goal, keep interfaces simple and consistent, write specific UI copy, and check accessibility (WCAG 2.2 AA) in every review. Save specs and critiques to docs/.',
    guards: [g('tool', 'Bash', 'block', 'Design sessions do not need a shell')],
    skillIds: ['sk-design-critique', 'sk-ux-copy', 'sk-accessibility-check', 'sk-design-spec', 'sk-user-flow'],
    agentIds: ['ag-ux-reviewer', 'ag-accessibility-auditor'],
    hookIds: [],
    connectorIds: [], packIds: [], suggestedConnectors: ['Figma', 'Miro'],
  },
];

const OLD_TEMPLATE_IDS = new Set(['coder', 'researcher', 'writer', 'analyst']);

/** Adds built-in items the workspace does not have yet and turns custom templates into kits. Edits to built-ins are kept. */
export function upgradeWorkspace(ws: Workspace): Workspace {
  const dismissed = new Set(ws.dismissed ?? []);
  const addMissing = <T extends { id: string }>(have: T[] | undefined, builtins: T[]) => {
    const list = have ?? [];
    const ids = new Set([...list.map(x => x.id), ...dismissed]);
    return [...list, ...builtins.filter(b => !ids.has(b.id)).map(b => structuredClone(b))];
  };
  const firstKits = !ws.kits;
  ws.skills = addMissing(ws.skills, BUILTIN_SKILLS);
  ws.agents = addMissing(ws.agents, BUILTIN_AGENTS);
  ws.hooks = addMissing(ws.hooks, BUILTIN_HOOKS);
  ws.kits = addMissing(ws.kits, BUILTIN_KITS);
  // Built-in text the user never edited takes the current wording and layout.
  for (const b of BUILTIN_SKILLS) { const k = ws.skills.find(x => x.id === b.id); if (k && k.body === LEGACY_TEXT.get(b.id)) k.body = b.body; }
  for (const b of BUILTIN_AGENTS) { const a = ws.agents.find(x => x.id === b.id); if (a && a.prompt === LEGACY_TEXT.get(b.id)) a.prompt = b.prompt; }
  for (const b of BUILTIN_HOOKS) { const h = ws.hooks.find(x => x.id === b.id); if (h && h.command === LEGACY_TEXT.get(b.id)) h.command = b.command; }
  // Kits saved before plan review existed get it once; a kit edited after that keeps the user's choice.
  const coding = ws.kits.find(k => k.id === 'coding');
  if (coding && coding.planReviewerIds === undefined) { coding.planReviewerIds = CODING_PLAN_REVIEWERS; coding.permissionMode = 'plan'; }
  if (firstKits) {
    for (const t of ws.templates ?? []) {
      if (OLD_TEMPLATE_IDS.has(t.id) || ws.kits.some(k => k.id === t.id)) continue;
      ws.kits.push({ id: t.id, name: t.name, description: t.description, instructions: t.instructions, model: t.model, guards: t.guards, skillIds: [], agentIds: [], hookIds: [], connectorIds: [], packIds: [] });
    }
  }
  ws.templates ??= [];
  return ws;
}
