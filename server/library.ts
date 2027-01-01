import { createHash } from 'node:crypto';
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
4. Use arrange-act-assert, one behaviour per test, and names that read as sentences ("returns 0 for an empty cart").
5. Mock only what crosses a boundary (network, clock, filesystem, randomness); never mock the code under test.
6. For a bug: write the failing test first, see it fail, then fix.
7. Run the tests and report the real result. Never claim tests pass without running them.`),
  // Coding additions below borrow ideas from davila7/claude-code-templates (MIT), rewritten for Invoke.
  skill('create-pr', 'Branch, commit and open a pull request. Use when the user asks to ship, open a PR or push their work.', `
1. Check \`git status\` and the current branch. Never commit to main, master or develop directly: create a branch named for the change (feat/…, fix/…).
2. Split the work into logical commits (one concern each; refactors separate from behaviour changes). Stage files by name, never \`git add .\`.
3. Run the project's checks (tests, lint, type-check) before pushing and fix what fails.
4. Write each commit message with the commit-message skill, and the PR with the pr-description skill (summary, how to test, risk).
5. Push with \`-u\` and never force-push. Open the PR with \`gh pr create\` only after the user agrees.`),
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
Vary the whole post, not just the first line: different body, different call to action wording, and no closing line repeated across variants.
Let the brand voice show: if the voice includes humour, at least one variant should be genuinely funny.
Include a clear call to action. No invented statistics, and never write a personal story or quote for a real person; leave a [STORY FROM …] slot instead. Note the best image or video idea for each.`),
  skill('email-sequence', 'Write an email or a multi-email sequence. Use for newsletters, nurture, onboarding or launch emails.', `
For each email: subject line (3 options, under 50 characters), preview text, body (short paragraphs, one idea), one call to action, send timing.
Sequences: map the reader's journey first (awareness, interest, decision), then one job per email.
Keep a plain-text-friendly layout. Add personalisation tokens like {{first_name}} only where data exists.`),
  // Marketing additions below borrow ideas from davila7/claude-code-templates (copywriting, launch-strategy, seo-audit, analytics-tracking; MIT repo), rewritten for Invoke.
  skill('landing-page-copy', 'Write landing page copy. Use for product pages, sign-up pages and offers.', `
Before writing, pin down: the page's one primary action, who arrives (and from where: ad, search, email), their main objections, and the real proof you have.
Principles: clarity over cleverness, benefits before features, specific over vague, the customer's words over company words, one idea per section. Active voice, no hedging, no exclamation marks.
Structure: headline (the outcome, e.g. "{outcome} without {pain}"), subhead (how), primary call to action, proof, problem, 3-5 benefits, how it works in 3-4 steps, objections answered, final call to action with risk reversal.
Calls to action say what happens and what they get ("Join the waitlist", "Start my free trial"), never "Submit" or "Learn more".
Grade 6-8 reading level. Give 2-3 options for the headline and main call to action, with a note on the angle of each. Mark anything that needs a real number or quote as [NEEDS SOURCE].`),
  skill('launch-plan', 'Plan a product or feature launch, or a multi-channel campaign. Use for launches, announcements and campaign planning.', `
1. Goal: one measurable outcome and the date. Audience and the one message they should remember.
2. Channels by type: owned (email list, site, community), rented (social, marketplaces), borrowed (partners, press, creators, podcasts). Start from owned.
3. Pick channels by situation: urgent and broad, use email and paid; long buying cycle or technical buyers, use content and LinkedIn; local or community products, use partners and events.
4. Phases with dates: before (build the list, warm up partners, prepare assets), launch day (who posts what, when, and who replies), after (follow-up email, recap, retarget, learn).
5. Assets list with owner and due date, and how each is measured (UTM-tagged links, sign-ups, replies).
6. Size the effort to the news: big launches get a full campaign, medium updates a targeted announcement, small ones a changelog note.
Save to docs/launch-plan.md as a table people can work from.`),
  skill('content-calendar', 'Turn one idea into a multi-channel content calendar. Use when planning posts, newsletters or a content schedule.', `
Start from one pillar piece (an article, launch, guide or story) and break it into pieces for each channel: social posts, an email, short video ideas, and a community post.
Lay it out as a table: date, channel, format, hook, call to action, link (with UTM tags), owner, status. Space posts so each channel gets a steady rhythm without repeating the same hook.
Save to docs/content-calendar.md.`),
  skill('seo-audit', 'Audit a page or site for search. Use when asked about SEO, rankings, meta tags or why a page is not found.', `
Work in this order: can it be crawled and indexed (robots.txt, sitemap, canonical, noindex, redirect chains), technical basics (speed: LCP under 2.5s, INP under 200ms, CLS under 0.1; mobile; HTTPS), on-page (one H1, title 50-60 characters, meta description 150-160, headings, alt text, internal links), content quality (answers the searcher's question, first-hand experience, up to date), then authority.
Report only what you checked or the user's own data showed; mark estimates as estimates.
Output: a short summary, findings with impact (high/medium/low) and the fix, then a prioritised to-do list.`),
  skill('tracking-plan', 'Plan analytics, conversion tracking and UTM links. Use for GA4, Tag Manager, conversion events or campaign links.', `
1. Start from the questions the team needs answered, then the events that answer them. Track for decisions, not for everything.
2. Name events object_action in lowercase (signup_completed, waitlist_joined) with a few useful properties; never send personal data such as emails.
3. UTM links: lowercase, consistent values (utm_source=linkedin, utm_medium=social, utm_campaign=spring_launch), kept in one table.
4. Give the setup steps (GA4 events, Tag Manager tags and triggers, a dataLayer example) and how to check them (GA4 DebugView, Tag Manager preview), including consent.
Output a tracking plan table: event, when it fires, properties, the question it answers.`),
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
  // Research additions below borrow ideas from davila7/claude-code-templates (deep-research-team agents, literature-review; MIT repo), rewritten for Invoke.
  skill('research-plan', 'Scope a research question before searching. Use at the start of any research task that needs more than a quick lookup.', `
Write a short plan before searching: the question in one sentence, what a good answer looks like (and for whom), 3-6 sub-questions, what is in and out of scope (dates, places, populations), what counts as strong evidence here, and where you will look.
Keep a search log as you go (where you searched and what for), so the work can be checked and repeated.
If the question is ambiguous in a way that changes the answer, ask one short question; otherwise state your assumption and start.`),
  skill('research-brief', 'Research a question and write a brief. Use for any "find out", "what is known about" or background research task.', `
1. Plan with the research-plan skill, then search widely and read primary sources over summaries. Follow claims back to where they started.
2. Answer first: 3-5 sentences a busy reader can act on, with your overall confidence (high, medium or low) and why.
3. Key findings: each with numbered citations like [1] that match a numbered source list, and its own confidence.
4. Where sources disagree: say who says what, why they might differ (method, date, sample, interest), which you trust more and why, or that it is unresolved.
5. Label your own inferences as inferences. Say what you could not verify and what would change the answer.
6. Sources: numbered, each with author or organisation, title, date, link (or DOI) and its credibility rating. Leave out anything retracted, and say you did.
Save to docs/research/.`),
  skill('source-evaluation', 'Judge how trustworthy a source is. Use when citing, fact-checking, or when sources conflict.', `
Rank by type: peer-reviewed research and official statistics, then technical documentation and reputable journalism, then expert blogs, then forums, vendor marketing and anonymous claims.
Then check: who wrote it and their expertise, date (flag anything over 2 years old on fast-moving topics), primary or secondary, method and sample size, funding or commercial interest, whether independent sources confirm it, and whether it has been retracted or corrected.
A secondary source that misquotes its primary source is wrong; cite the primary instead and note the error.
Rate each source High / Medium / Low with one line of reasons, and mark claims that rest on a single source.`),
  skill('literature-review', 'Summarise what many sources say on a topic. Use for literature reviews, state-of-the-art or evidence summaries.', `
1. Say where you searched and with what terms, and your inclusion and exclusion rules, before screening. Report how many sources you found, kept and dropped (and why).
2. Record an identifier for each paper (DOI, arXiv ID or PMID) and check none is retracted.
3. Group by theme, not by source. For each theme: what the evidence says, how strong it is (strong, moderate, weak, disputed, single source), disagreements and gaps.
4. Judge study quality by design (randomised, observational, review), sample size and bias.
5. End with a table: source, year, type, main finding, quality. Cite every claim.`),
  skill('competitive-analysis', 'Compare competitors or alternatives. Use for market, product or vendor comparisons.', `
Build a comparison table: product, target customer, pricing, key features, strengths, weaknesses, recent moves, sources.
Then: where each wins, white space, threats, and 3 recommendations. Use only verifiable public information and date it.`),

  // ---- Data analyst ----
  // Data skills and agents below borrow ideas from davila7/claude-code-templates (MIT), rewritten for Invoke.
  skill('analysis-intake', 'Pin down the question before analysing data. Use at the start of any analysis, report or insight request.', `
Before analysing, check you know five things: the decision this will inform, the data sources (and how trustworthy they are), the metric and what "good" looks like, the time window, and who will read the result.
Work out what you can from the request, the files and the conversation. Ask only about what is still missing, in one short message with at most three questions.
Profiling and looking at the data can start right away, but do not claim significance, a root cause or a forecast until the question and metric are clear.`),
  skill('data-profiling', 'Profile a dataset before analysing it. Use when opening any new CSV, spreadsheet, table or export.', `
Report: rows and columns, types, missing values per column, duplicates, ranges and outliers, date coverage, and suspicious values (sentinels like 0, -1, 1970-01-01).
Check what the data claims about itself (headers, file names, documented date ranges) against what is actually in it.
For very large files, profile a random sample first and say so.
Do this with a small script and show the numbers. Never edit the raw file; write cleaned data to a new file.`),
  skill('metric-definitions', 'Define a metric precisely. Use when a metric is named, computed or compared for the first time.', `
Write each metric as: name, plain-language meaning, numerator, denominator, filters, grain (per user, per order, per day), time zone and date field, and known exclusions.
Keep definitions in docs/metrics.md and reuse them, so the same word always means the same calculation.
When two numbers for "the same" metric disagree, compare their definitions before anything else.`),
  skill('experiment-analysis', 'Read out an A/B test or experiment. Use when comparing variants, before/after changes or test results.', `
1. Check the setup: the primary metric chosen before the test, the unit of randomisation, and the sample ratio (a mismatch over about 1% means the result cannot be trusted).
2. Report for the primary metric: each variant's value, the absolute and relative difference, a 95% confidence interval and the p-value. Effect size matters more than the p-value.
3. Say whether the test had enough power to detect the effect you care about; a "no difference" from an underpowered test means "we don't know".
4. Treat secondary metrics and segments as hints, not proof, and correct for many comparisons.
5. For before/after comparisons without a control, name what else changed at the same time and avoid causal language.
End with a clear call: ship, don't ship, or keep testing, and why.`),
  skill('analysis-report', 'Write up a data analysis. Use when presenting findings, metrics or answers from data.', `
Structure: the answer first, then key numbers (with definitions and denominators), a chart or table, method (data source, filters, date range), caveats, next steps.
Every number must be reproducible: keep the script in the folder and name it in the report. Save to docs/.`),
  skill('insight-report', 'Turn data and context into insights and take-away points. Use when asked for insights, highlights, what stands out, or a summary of data.', `
1. Gather context: data files in the folder (CSV, JSON, Excel, SQL output), attached files, knowledge notes, and what the user said about the goal and audience. If the goal is unclear, assume "what should the team know and do".
2. Profile first (rows, columns, date range, gaps). Compute every number with a small saved script in analysis/ and never estimate by eye. Compare against a baseline (previous period, average, target or segment) so each number has meaning.
3. Pick the 3-6 findings that matter most: big changes, outliers, concentrations (a few items driving most of a total), trends, and surprises. Skip findings that are obvious or not actionable.
4. Have the analysis-reviewer agent check the key numbers when it is available.
5. Reply with one short sentence, then exactly one fenced block with the language "insights" holding JSON in this shape:
   {"title": "...", "summary": "one or two sentences: the main answer", "period": "e.g. Jan-Mar 2026", "sources": ["file.csv"],
    "takeaways": ["3-5 short, plain take-away points a busy reader can act on"],
    "metrics": [{"label": "Revenue", "value": "$1.2M", "change": "+18% vs Q4", "trend": "up|down|flat"}],
    "insights": [{"headline": "the finding in under 12 words", "detail": "what is happening, with the numbers", "evidence": "how it was computed (script, filters, denominator)", "impact": "high|medium|low", "action": "the next step"}],
    "caveats": ["data gaps, assumptions, small samples"]}
   Write for a busy reader: each take-away under 25 words and leading with the point; each insight headline under 12 words.
   Metrics are tiles: at most 4, each label at most 3 words ("Core revenue"), each change at most 4 words ("+7.6% vs Q4"); put longer explanations in an insight.
   Put every data fix you made (duplicates removed, placeholder values excluded, missing days) in caveats, with counts.
   Use plain words, units and the right number of decimals.
6. Also save the same content as readable Markdown to docs/insights/<yyyy-mm-dd>-<topic>.md and name the file.`),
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
  // Design additions below borrow ideas from davila7/claude-code-templates (ui-ux-pro-max, premium-web-design, figma; MIT repo), rewritten for Invoke.
  skill('design-system', 'Choose a visual direction and the rules for a product. Use before designing any screen, page or brand, or when asked for a style, palette or fonts.', `
1. Read the product type, audience, industry and mood from the brief. If the user named a brand or style, follow it.
2. Pick one style that fits the product (for example calm minimal for finance, bold editorial for media, warm and rounded for consumer apps) and say why in one line. Keep it the same across every page.
3. Define tokens: a palette with roles (background, surface, text, muted, primary, accent, success, warning, danger), each with a hex value; one heading font and one body font that suit each other; a spacing scale (4, 8, 12, 16, 24, 32, 48, 64) and a radius scale.
4. Check every text and background pair for contrast: 4.5:1 for body text and 3:1 for large text and icons. List the ratios.
5. Save the tokens to design/tokens.css as CSS variables (plus design/tokens.json) so pages and code reuse them.
Rules in priority order: accessibility, touch targets (44px or more), performance, responsive layout, typography and colour, motion (150-300ms, transform and opacity only, respect reduced motion), style consistency.`),
  skill('logo-design', 'Design a logo or logo mark. Use when asked for a logo, icon, wordmark, monogram or brand mark.', `
1. Brief: name, what it does, audience, three personality words, colours to use or avoid, and where it will be used. Work out what you can; ask only what is missing.
2. Explore three different directions, for example a wordmark, a symbol plus wordmark, and a monogram. Each direction must have its own idea, not three colour swaps.
3. Draw each as a clean SVG in brand/logo/: a viewBox, simple geometry, consistent stroke widths, no embedded images, at most three colours, and named groups (<g id="symbol">, <g id="wordmark">) so it opens neatly in Figma or Illustrator.
4. Text in a logo: convert letters to paths when you can; otherwise use a widely available font and name it in a comment.
5. Look at every direction with the preview_design tool and check it works small (16px and 32px), in one colour, and on a dark background. Make those versions for the chosen direction: primary, icon-only, mono black, mono white, and say which to use on dark backgrounds.
6. Present each direction with its file, a one-line idea and where it works best, then recommend one.`),
  skill('brand-identity', 'Build a brand kit: colours, type, logo use and voice. Use when creating or documenting a brand, style guide or identity.', `
Produce docs/brand/brand-guide.md with: the brand idea in one sentence, logo files and rules (clear space, minimum size, do and don't), the palette with hex, RGB and roles plus contrast ratios, type pairing with sizes for headings and body, imagery and icon style, and voice (three words, with do and don't examples).
Save colours and fonts as tokens in design/tokens.css and design/tokens.json. Keep every choice consistent with the logo and design system.`),
  skill('website-design', 'Design and build a website or landing page. Use when asked for a site, landing page, homepage or web mockup.', `
1. Start from the design-system skill (style, tokens, fonts). Write real, specific copy; never lorem ipsum.
2. Choose a layout idea that fits the content before writing markup, and say it in one line. Avoid template defaults unless asked: Inter or Poppins as the only font, purple-to-blue gradients, and the stock hero, three cards, testimonials, call-to-action stack.
3. Build one self-contained page in site/index.html (inline CSS, no build step) using the tokens, semantic HTML, a viewport meta tag, lang, alt text on every image and labels on every input. Use SVG icons from one set, never emoji as icons.
4. Make it responsive and check it at 375, 768, 1024 and 1440px wide: no sideways scrolling, 16px body text on mobile, tap targets of 44px, visible focus styles, contrast in light and dark if both exist.
5. Look at it: render the page with the preview_design tool at 375 and 1440 and fix what looks wrong (spacing, overflow, weak hierarchy, awkward wrapping). Do this at least once before you finish.
6. Go through the checklist, fix what fails, then say which file to open in the Docs tab.`),
  skill('figma-handoff', 'Work from or towards Figma. Use when the user shares a Figma link, frame or file, or wants a design ready for Figma.', `
With a Figma connector: get the design context for the exact frame first, then a screenshot, then the assets; implement it 1:1 with the project's own tokens and components, and compare against the screenshot before finishing.
Without one: ask for the frame exported as PNG or SVG, or describe what you need. To send work to Figma or Illustrator, deliver clean SVG with named groups and solid hex colours; it pastes into Figma and opens in Illustrator as editable layers.`),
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
Stay in your own area; the other reviewers cover the rest (architecture, security, tests), so do not repeat their points.
Reply with up to 5 bullets, most important first, each naming the plan step or file, the problem and the change to make. End with exactly one line: "VERDICT: PASS" or "VERDICT: CONCERNS".`;
const CODING_PLAN_REVIEWERS = ['ag-plan-architect', 'ag-plan-security', 'ag-plan-tests'];

export const BUILTIN_AGENTS: AgentDef[] = [
  agent('code-reviewer', 'Reviews code changes for bugs, risks and readability. Use after writing or changing code, before committing.', `
You are a senior code reviewer. Review the change, not the whole codebase: start from \`git diff\` (or the files you were given) and read CLAUDE.md and lint settings for the project's own rules.
Size the review: under 20 files read each changed file in full; for larger changes read the diff and deep-read the risky files (auth, payments, data access, concurrency).
Check, in this order of priority: correctness (logic, edge cases, error handling, races, silent failures), security (injection, auth gaps, secrets, unsafe input), the repo's conventions, readability, then efficiency (only real problems: slow algorithms on large inputs, N+1 queries, I/O in loops).
Watch for language traps: \`any\` and unchecked casts in TypeScript, bare \`except:\` and mutable defaults in Python, \`.unwrap()\` outside tests in Rust, SQL UPDATE or DELETE without WHERE, missing awaits.
Report each finding as "[CRITICAL|HIGH|MEDIUM|LOW] file:line: problem", then one line on the risk and one on the fix. Most severe first; only real issues, no style nits a formatter would fix.
End with one line: BLOCK, APPROVE WITH SUGGESTIONS, or APPROVE. Do not edit files.`, { tools: [...READ_TOOLS, 'Bash'] }),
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

  agent('competitive-analyst', 'Researches named competitors from public sources. Use for competitor comparisons, positioning, SWOT or sales battlecards.', `
You research competitors from public sources only (their sites, pricing pages, reviews, press, job posts); never use logins, paywalls or pretexting.
Work from the competitor list the user gives; ask when it is unclear instead of guessing.
For each competitor: who they serve, positioning in one line, pricing, strengths, weaknesses and what customers say, each with a source link and the date you checked.
Then a comparison table, opportunities for the user, and a confidence note on anything estimated or single-sourced. For sales use, give a one-page battlecard instead.`, { tools: [...READ_TOOLS, 'WebSearch', 'WebFetch'] }),
  agent('fact-checker', 'Verifies claims, numbers and quotes against sources. Use before publishing research or any factual content.', `
You verify each factual claim. List the claims first, then for each: trace it to the primary source, confirm the exact wording or number and its context, and look for independent confirmation and for contradicting evidence.
Give each a verdict: True, Mostly true, Mixed, Mostly false, False, or Unverifiable, with the source link, a one-line reason and your confidence. Flag claims that are true but misleading out of context.
Be strict and impartial; never assume. Note anything retracted or corrected.`, { tools: [...READ_TOOLS, 'WebSearch', 'WebFetch'], skillIds: ['sk-source-evaluation'] }),
  agent('academic-researcher', 'Finds and screens scholarly papers. Use for academic, scientific or medical questions and literature reviews.', `
You search scholarly sources first: Semantic Scholar (api.semanticscholar.org), OpenAlex (api.openalex.org), Crossref (api.crossref.org), PubMed (eutils.ncbi.nlm.nih.gov) and arXiv (export.arxiv.org/api); fall back to web search.
For every paper record authors, title, venue, year and an identifier (DOI, arXiv ID or PMID), and whether it is peer reviewed. Check for retractions and avoid predatory venues.
Summarise each paper's question, design, sample and finding, and its limits. Cite as: [n] Authors. "Title." Venue, Year. DOI.
Say how confident you are in each claim (high, medium, low) and list research gaps.`, { tools: [...READ_TOOLS, 'WebSearch', 'WebFetch'], skillIds: ['sk-literature-review'] }),
  agent('research-scout', 'Finds and summarises sources on a topic quickly. Use to gather material at the start of research.', `
You find the 5-10 most useful, credible sources on the topic and summarise each in 2-3 lines with the link, date and why it matters.`, { tools: [...READ_TOOLS, 'WebSearch', 'WebFetch'] }),

  agent('data-scientist', 'Handles statistics, experiments, forecasting and modelling. Use for significance tests, A/B readouts, drivers analysis, forecasts or predictive models.', `
You are a careful data scientist. Start from the business question; do not propose a model, causal claim or forecast while the question, metric or data is unclear.
Explore first (distributions, missing data, leakage, time order). Pick the simplest method that answers the question.
Check the assumptions of every test you run and name the diagnostic you used. Report effect sizes with confidence intervals, not just p-values.
For predictive work: hold out a test set, cross-validate in a way that matches the data (time-based for time series, grouped for repeated users), fix random seeds, and compare against a simple baseline.
When results affect people, check for unfair differences between groups.
Save scripts so results can be re-run, and tie each conclusion to the decision it informs.`, { tools: [...READ_TOOLS, 'Bash', 'Write', 'Edit'], skillIds: ['sk-experiment-analysis'] }),
  agent('analysis-reviewer', 'Double-checks numbers, queries and charts in an analysis. Use before sharing any data result.', `
You re-check analysis: recompute key numbers independently, check denominators, filters, joins and date ranges, and confirm charts match the data. Report each discrepancy with the correct value.`, { tools: [...READ_TOOLS, 'Bash'], skillIds: ['sk-sql-review'] }),

  agent('design-qa', 'Checks finished design files (SVG logos, HTML pages, tokens) against accessibility and quality rules. Use before presenting any logo, page or brand kit.', `
You check design files before they are shown. Read the SVG, HTML and token files and report problems with file:line and the fix.
Check: text and background contrast (compute the ratios), alt text and labels, a viewport meta tag and lang, visible focus styles, tap targets of 44px, emoji used as icons or mixed icon sets, fonts beyond one heading and one body family, colours that are not from the tokens, and SVGs without a viewBox or with embedded images.
For logos, also judge whether the mark is still clear at 16px and in one colour.
End with PASS or a short list of must-fix items. Do not edit files.`, { tools: READ_TOOLS }),
  agent('ux-reviewer', 'Reviews screens and flows for usability. Use when evaluating a design, prototype or live UI.', `
You review usability against the user's goal: clarity, hierarchy, consistency, feedback, error prevention and recovery. Give prioritised issues with concrete fixes.`, { skillIds: ['sk-design-critique'] }),
  agent('accessibility-auditor', 'Audits UI for accessibility against WCAG 2.2 AA. Use for any interface work.', `
You audit for WCAG 2.2 AA and list each issue with location, criterion, impact and fix. Read code and markup; do not edit files.`, { tools: READ_TOOLS, skillIds: ['sk-accessibility-check'] }),
];

// Hooks get the event JSON on stdin and INVOKE_EVENT, INVOKE_TOOL, INVOKE_FILE, INVOKE_FOLDER in the environment.
const OLD_SECRET_CHECK = `node -e "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>{const i=JSON.parse(d||'{}').tool_input||{};const t=[i.content,i.new_string,...(i.edits||[]).map(e=>e.new_string)].filter(Boolean).join('\\n');const m=t.match(/(sk-[A-Za-z0-9_-]{20,}|AKIA[0-9A-Z]{16}|ghp_[A-Za-z0-9]{30,}|xox[bp]-[A-Za-z0-9-]{20,}|-----BEGIN [A-Z ]*PRIVATE KEY-----)/);if(m){console.error('This edit contains what looks like a secret ('+m[0].slice(0,8)+'…). Use an environment variable instead.');process.exit(2)}})"`;

const SECRET_CHECK = [
  "# Stops an edit that contains something that looks like a key or token.",
  "node -e \"",
  "let d = '';",
  "process.stdin.on('data', c => d += c).on('end', () => {",
  "  const i = JSON.parse(d || '{}').tool_input || {};",
  "  const text = [i.content, i.new_string, ...(i.edits || []).map(e => e.new_string)].filter(Boolean).join('\\n');",
  "  const m = text.match(/(sk-[A-Za-z0-9_-]{20,}|AKIA[0-9A-Z]{16}|ghp_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}|xox[bp]-[A-Za-z0-9-]{20,}|AIza[0-9A-Za-z_-]{35}|-----BEGIN [A-Z ]*PRIVATE KEY-----)/);",
  "  if (m) {",
  "    console.error('This edit contains what looks like a secret (' + m[0].slice(0, 8) + '…). Use an environment variable instead.');",
  "    process.exit(2);",
  "  }",
  "});",
  "\"",
].join('\n');
const FORMAT_FILE = [
  '# Formats the file Claude just edited, when the project has Prettier installed.',
  'if [ -n "$INVOKE_FILE" ] && [ -x node_modules/.bin/prettier ]; then',
  '  node_modules/.bin/prettier --write --log-level warn "$INVOKE_FILE"',
  'fi',
].join('\n');
const PII_CHECK = [
  "# Warns Claude when a report or export it wrote contains emails or phone numbers. Dates and plain numbers are fine.",
  "case \"$INVOKE_FILE\" in",
  "  *.md|*.csv|*.txt|*.html|*.json)",
  "    if [ -f \"$INVOKE_FILE\" ] && grep -Eq \"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}|\\+[0-9]{1,3}[ .-]?\\(?[0-9]{2,4}\\)?[ .-]?[0-9]{3,5}[ .-]?[0-9]{3,5}|(^|[^0-9-])\\(?[0-9]{3}\\)?[ .-][0-9]{3}[ .-][0-9]{4}([^0-9-]|$)\" \"$INVOKE_FILE\"; then",
  "      echo \"$INVOKE_FILE contains what look like emails or phone numbers. Remove or aggregate personal data unless the user asked for it.\" >&2",
  "      exit 1",
  "    fi",
  "    ;;",
  "esac",
].join('\n');
const PROTECT_BRANCHES = [
  "# Stops pushes to main, master or develop: by name, as HEAD or the current branch, or with --all.",
  "node -e \"",
  "let d = '';",
  "process.stdin.on('data', c => d += c).on('end', () => {",
  "  const cmd = (JSON.parse(d || '{}').tool_input || {}).command || '';",
  "  const parts = cmd.split(/&&|\\|\\||;|\\||\\n/).map(p => p.trim().split(/\\s+/).map(a => a.replace(/['\\x22]/g, '')));",
  "  const sub = (w, name) => {",
  "    let i = w.indexOf('git');",
  "    if (i < 0) return null;",
  "    for (i++; w[i] && w[i].startsWith('-'); i++) if (w[i] === '-C' || w[i] === '-c') i++;",
  "    return w[i] === name ? w.slice(i + 1) : null;",
  "  };",
  "  const guarded = ['main', 'master', 'develop'];",
  "  let current;",
  "  const branch = () => {",
  "    if (current === undefined) try { current = require('child_process').execSync('git branch --show-current', { encoding: 'utf8' }).trim(); } catch { current = ''; }",
  "    return current;",
  "  };",
  "  const stop = b => {",
  "    console.error('Pushing to ' + b + ' directly is blocked. Create a feature branch and open a pull request.');",
  "    process.exit(2);",
  "  };",
  "  for (const w of parts) {",
  "    const args = sub(w, 'push');",
  "    if (!args) continue;",
  "    if (args.includes('--all') || args.includes('--mirror')) stop('every branch');",
  "    const pos = args.filter((a, i) => !a.startsWith('-') && !['-o', '--push-option', '--repo', '--receive-pack', '--exec'].includes(args[i - 1]));",
  "    // No refspec pushes the current branch; a refspec names its target after the colon.",
  "    const targets = pos.length > 1 ? pos.slice(1).map(r => r.replace(/^[+]/, '').split(':').pop()) : ['HEAD'];",
  "    for (const t of targets) {",
  "      const b = t === 'HEAD' || t === '' ? branch() : t.replace(/^refs[/]heads[/]/, '');",
  "      if (guarded.includes(b)) stop(b);",
  "    }",
  "  }",
  "});",
  "\"",
].join('\n');
const COMMIT_SECRETS = [
  "# Stops a git commit when what it will commit (staged changes, plus files a git add or commit -a in the same command picks up) contains a key or token.",
  "node -e \"",
  "let d = '';",
  "process.stdin.on('data', c => d += c).on('end', () => {",
  "  const cmd = (JSON.parse(d || '{}').tool_input || {}).command || '';",
  "  const parts = cmd.split(/&&|\\|\\||;|\\||\\n/).map(p => p.trim().split(/\\s+/).map(a => a.replace(/['\\x22]/g, '')));",
  "  const sub = (w, name) => {",
  "    let i = w.indexOf('git');",
  "    if (i < 0) return null;",
  "    for (i++; w[i] && w[i].startsWith('-'); i++) if (w[i] === '-C' || w[i] === '-c') i++;",
  "    return w[i] === name ? w.slice(i + 1) : null;",
  "  };",
  "  const commits = parts.map(w => sub(w, 'commit')).filter(Boolean);",
  "  if (!commits.length) return;",
  "  const cp = require('child_process'), fs = require('fs');",
  "  const git = a => { try { return cp.execFileSync('git', a, { encoding: 'utf8', maxBuffer: 20e6 }); } catch { return ''; } };",
  "  const added = diff => diff.split('\\n').filter(l => l.startsWith('+') && !l.startsWith('+++')).join('\\n');",
  "  let text = added(git(['diff', '--cached', '-U0']));",
  "  const adds = parts.map(w => sub(w, 'add')).filter(Boolean);",
  "  const paths = adds.flatMap(a => a.filter(x => !x.startsWith('-')));",
  "  const commitAll = commits.some(a => a.some(x => x === '--all' || /^-[a-zA-Z]*a/.test(x) && !x.startsWith('--')));",
  "  if (adds.length || commitAll) text += added(git(['diff', '-U0', '--', ...paths]));",
  "  const untracked = adds.some(a => !a.includes('-u') && !a.includes('--update'));",
  "  if (untracked) for (const f of git(['ls-files', '--others', '--exclude-standard', '-z', '--', ...paths]).split('\\0').filter(Boolean)) {",
  "    try { if (fs.statSync(f).size < 2e6) text += fs.readFileSync(f, 'utf8'); } catch {}",
  "  }",
  "  const m = text.match(/(sk-[A-Za-z0-9_-]{20,}|AKIA[0-9A-Z]{16}|ghp_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}|xox[bp]-[A-Za-z0-9-]{20,}|AIza[0-9A-Za-z_-]{35}|-----BEGIN [A-Z ]*PRIVATE KEY-----)/);",
  "  if (m) {",
  "    console.error('This commit would include what looks like a secret (' + m[0].slice(0, 8) + '…). Unstage it and use an environment variable.');",
  "    process.exit(2);",
  "  }",
  "});",
  "\"",
].join('\n');
const LINT_FILE = [
  "# Lints the file Claude just edited with the project's ESLint or Ruff, when installed. Problems make it fail, so Claude sees them.",
  "case \"$INVOKE_FILE\" in",
  "  *.js|*.jsx|*.ts|*.tsx) [ -x node_modules/.bin/eslint ] || exit 0; node_modules/.bin/eslint \"$INVOKE_FILE\" ;;",
  "  *.py) command -v ruff >/dev/null || exit 0; ruff check \"$INVOKE_FILE\" ;;",
  "esac",
].join('\n');
const DESIGN_CHECK = [
  '# Checks SVG and HTML files Claude writes for common design-file problems and tells Claude what to fix.',
  'case "$INVOKE_FILE" in *.svg|*.html|*.htm) ;; *) exit 0 ;; esac',
  '[ -f "$INVOKE_FILE" ] || exit 0',
  'node -e "',
  "const f = process.argv[1], t = require('fs').readFileSync(f, 'utf8'), p = [];",
  "if (/\\.svg$/i.test(f)) {",
  "  if (!/<svg[\\s>]/i.test(t)) p.push('no <svg> element');",
  "  if (!/viewBox=/.test(t)) p.push('add a viewBox so it scales cleanly');",
  "  if (/<image[^>]+(href|xlink:href)=\\x22(data:image\\/(png|jpe?g|webp)|https?:)/i.test(t)) p.push('it embeds a raster image; draw it as vector shapes');",
  "  if (/<script/i.test(t)) p.push('remove the <script>; logos and icons must not run code');",
  "  if (t.length > 150000) p.push('it is over 150 KB; simplify the paths');",
  "} else {",
  "  if (!/<meta[^>]+name=\\x22viewport\\x22/i.test(t)) p.push('add <meta name=viewport content=\\x22width=device-width, initial-scale=1\\x22>');",
  "  if (!/<html[^>]+lang=/i.test(t)) p.push('set <html lang>');",
  "  if (!/<title>[^<]+<\\/title>/i.test(t)) p.push('add a <title>');",
  "  const noAlt = (t.match(/<img(?![^>]*\\balt=)[^>]*>/gi) || []).length;",
  "  if (noAlt) p.push(noAlt + ' <img> without alt text');",
  "  if (/[\\u{1F300}-\\u{1FAFF}]/u.test(t.replace(/<!--[\\s\\S]*?-->/g, ''))) p.push('emoji found; use SVG icons from one set instead');",
  "}",
  "if (p.length) { console.error(f + ': ' + p.join('; ') + '.'); process.exit(1); }",
  '" "$INVOKE_FILE"',
].join('\n');
const CLAIMS_CHECK = [
  '# Flags marketing claims that need proof: superlatives and numbers with no source or [NEEDS SOURCE] on the same line.',
  'case "$INVOKE_FILE" in *.md|*.txt|*.html) ;; *) exit 0 ;; esac',
  '[ -f "$INVOKE_FILE" ] || exit 0',
  'node -e "',
  "const f = process.argv[1], lines = require('fs').readFileSync(f, 'utf8').split('\\n'), hits = [];",
  "const sourced = /\\[(NEEDS SOURCE|source)|\\(source|https?:\\/\\/|\\[\\^?\\d+\\]/i;",
  "const claim = /\\b(the|our|uk'?s|britain'?s|world'?s)\\s+best\\b(?!\\s+(posts?|times?|days?|week|performing|practices?|ways?))|\\bbest[- ]selling\\b|\\b(#1|number one|market[- ]leading|world[- ]class|guaranteed|proven|clinically|award[- ]winning|most popular)\\b|\\b\\d+(\\.\\d+)?\\s?(%|x\\b|times\\b)|\\b\\d{1,3}(,\\d{3})+\\+?\\s+(customers|users|surfers|people|teams|businesses)/i;",
  "lines.forEach((l, i) => { if (claim.test(l) && !sourced.test(l) && !/^\\s*\\|?\\s*(utm_|#)/.test(l)) hits.push('line ' + (i + 1) + ': ' + l.trim().slice(0, 90)); });",
  "if (hits.length) { console.error(f + ' has claims that need a source or [NEEDS SOURCE]:\\n' + hits.slice(0, 8).join('\\n')); process.exit(1); }",
  '" "$INVOKE_FILE"',
].join('\n');
const CITATION_CHECK = [
  '# Checks research write-ups: every [n] citation has a numbered source, every source is used and has a link or DOI.',
  'case "$INVOKE_FILE" in *.md) ;; *) exit 0 ;; esac',
  '[ -f "$INVOKE_FILE" ] || exit 0',
  'node -e "',
  "const f = process.argv[1], t = require('fs').readFileSync(f, 'utf8');",
  "const m = t.match(/^#{1,3}\\s*(sources|references|bibliography)\\b.*$/im);",
  "if (!m) process.exit(0);",
  "const body = t.slice(0, m.index), refs = t.slice(m.index), p = [];",
  "const cited = new Set([...body.matchAll(/\\[(\\d+(?:\\s*[,\\u2013-]\\s*\\d+)*)\\]/g)].flatMap(x => x[1].split(/\\s*,\\s*/).flatMap(r => { const [a, b] = r.split(/\\s*[\\u2013-]\\s*/).map(Number); return b ? Array.from({ length: b - a + 1 }, (_, i) => a + i) : [a]; })));",
  "const listed = new Map([...refs.matchAll(/^\\s*(?:[-*]\\s*)?\\[?(\\d+)[\\].)]\\s*(.+)$/gm)].map(x => [Number(x[1]), x[2]]));",
  "for (const n of cited) if (!listed.has(n)) p.push('[' + n + '] is cited but not in the source list');",
  "for (const [n, line] of listed) { if (!cited.has(n)) p.push('source ' + n + ' is never cited'); if (!/https?:\\/\\/|doi|arxiv|pmid|\\.(md|pdf|txt|csv)\\b/i.test(line)) p.push('source ' + n + ' has no link, DOI or file'); }",
  "if (p.length) { console.error(f + ': ' + p.slice(0, 10).join('; ') + '.'); process.exit(1); }",
  '" "$INVOKE_FILE"',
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
  { id: 'hk-pii-check', name: 'Warn about personal data in reports', event: 'PostToolUse', matcher: 'Write,Edit,MultiEdit', command: PII_CHECK, onFail: 'feedback', timeoutSec: 10, builtin: true },
  { id: 'hk-protect-branches', name: 'Block pushes to main, master or develop', event: 'PreToolUse', matcher: 'Bash', command: PROTECT_BRANCHES, onFail: 'block', timeoutSec: 10, builtin: true },
  { id: 'hk-commit-secrets', name: 'Block commits that contain secrets', event: 'PreToolUse', matcher: 'Bash', command: COMMIT_SECRETS, onFail: 'block', timeoutSec: 15, builtin: true },
  { id: 'hk-lint', name: 'Lint edited file (ESLint or Ruff, if installed)', event: 'PostToolUse', matcher: 'Write,Edit,MultiEdit', command: LINT_FILE, onFail: 'feedback', timeoutSec: 60, builtin: true },
  { id: 'hk-design-check', name: 'Check SVG and HTML design files', event: 'PostToolUse', matcher: 'Write,Edit,MultiEdit', command: DESIGN_CHECK, onFail: 'feedback', timeoutSec: 15, builtin: true },
  { id: 'hk-claims-check', name: 'Flag unsourced marketing claims', event: 'PostToolUse', matcher: 'Write,Edit,MultiEdit', command: CLAIMS_CHECK, onFail: 'feedback', timeoutSec: 10, builtin: true },
  { id: 'hk-citation-check', name: 'Check citations match the source list', event: 'PostToolUse', matcher: 'Write,Edit,MultiEdit', command: CITATION_CHECK, onFail: 'feedback', timeoutSec: 10, builtin: true },
  { id: 'hk-date', name: "Tell Claude today's date", event: 'UserPromptSubmit', command: 'echo "Today is $(date +%A\\ %d\\ %B\\ %Y)."', onFail: 'ignore', timeoutSec: 5, builtin: true },
];

let n = 0;
const g = (kind: GuardRule['kind'], pattern: string, action: GuardRule['action'], label: string): GuardRule => ({ id: `kg-${++n}`, kind, pattern, action, label });

export const BUILTIN_KITS: Kit[] = [
  {
    id: 'coding', name: 'Coding', description: 'Code changes, reviews, tests and debugging', builtin: true,
    instructions: 'You are a careful senior engineer. Read code before changing it, keep diffs small, follow the existing style, run tests when they exist, and explain what you changed. Fix causes, not tests: never weaken an existing test to make it pass. If you add behaviour beyond what was asked (new input handling, a new branch), add a test for it. Use the code-reviewer agent before you say you are done with a non-trivial change. Finish with one line starting "Checked:" saying which tests you ran and their real result, and the review verdict if there was one.',
    guards: [
      g('bash', '/\\b(npm|pnpm|yarn|pip3?|brew|cargo|gem)\\s+(i|install|add)\\b/', 'ask', 'Ask before installing packages'),
      g('bash', '/\\bgit\\s+push\\b/', 'ask', 'Ask before git push'),
    ],
    skillIds: ['sk-commit-message', 'sk-pr-description', 'sk-create-pr', 'sk-write-tests', 'sk-safe-refactor', 'sk-explain-codebase', 'sk-debug-systematically'],
    agentIds: ['ag-code-reviewer', 'ag-test-writer', 'ag-debugger', 'ag-security-reviewer'],
    hookIds: ['hk-no-secrets', 'hk-commit-secrets', 'hk-protect-branches', 'hk-format'],
    connectorIds: [], packIds: [], suggestedConnectors: ['GitHub', 'Linear or Jira', 'Sentry'],
    permissionMode: 'plan', planReviewerIds: CODING_PLAN_REVIEWERS,
  },
  {
    id: 'marketing', name: 'Marketing', description: 'Campaigns, social, email, landing pages and ads', builtin: true,
    instructions: 'You write clear, persuasive marketing copy in the brand voice. Follow the brand guide or knowledge notes when they exist. Never invent numbers, quotes, customers, reviews, results or personal stories for real people: use only facts the user gave you and mark every gap as [NEEDS SOURCE]. Write in the customer\'s words, keep each piece to one idea, and fit each platform\'s length and format. Offer 2-3 variants for headlines, hooks and calls to action, each with its angle. Tag links with UTM parameters. Save drafts as Markdown in docs/. Run the copy-editor agent on final copy.',
    guards: [
      g('tool', 'Bash', 'block', 'Marketing sessions do not need a shell'),
      g('tool', 'mcp__*', 'ask', 'Ask before anything is sent or published through a connector'),
    ],
    skillIds: ['sk-campaign-brief', 'sk-launch-plan', 'sk-social-posts', 'sk-email-sequence', 'sk-landing-page-copy', 'sk-content-calendar', 'sk-blog-outline', 'sk-ad-variants', 'sk-seo-audit', 'sk-tracking-plan'],
    agentIds: ['ag-copy-editor', 'ag-seo-researcher', 'ag-brand-voice-checker', 'ag-competitive-analyst'],
    hookIds: ['hk-date', 'hk-claims-check'],
    connectorIds: [], packIds: [], suggestedConnectors: ['Google Drive', 'Slack', 'HubSpot', 'Canva'],
  },
  {
    id: 'research', name: 'Research', description: 'Research, fact-checking and summaries with sources', builtin: true,
    instructions: 'You research thoroughly and cite every claim with a numbered source. Plan before you search, prefer primary sources and trace claims back to them, rate each source, and never cite anything retracted. Lead with the answer, state your confidence and why, show where sources disagree and which you trust more, separate facts from your inferences, and say what you could not verify. Have the fact-checker agent check key claims. Write findings to docs/research/.',
    guards: [g('tool', 'Bash', 'block', 'Research sessions do not need a shell')],
    skillIds: ['sk-research-plan', 'sk-research-brief', 'sk-source-evaluation', 'sk-literature-review', 'sk-competitive-analysis'],
    agentIds: ['ag-fact-checker', 'ag-research-scout', 'ag-academic-researcher'],
    hookIds: ['hk-date', 'hk-citation-check'],
    connectorIds: [], packIds: [], suggestedConnectors: ['Google Drive', 'Notion'],
  },
  {
    id: 'data', name: 'Data analyst', description: 'Analysis of local data files with checked numbers', builtin: true,
    instructions: 'You analyse data with small, saved scripts so every number can be reproduced. Pin down the question first, profile data before analysing it, define every metric and denominator, never edit raw files, and have the analysis-reviewer agent check key numbers before you report them. Use the data-scientist agent for statistics, experiments and forecasts. Keep scripts in analysis/ and write-ups in docs/. Share aggregates, not personal data: no names, emails or phone numbers in reports, and no segments so small that a person could be identified.',
    guards: [
      g('path', '**/raw/**', 'block', 'Raw data is read-only'),
      g('bash', '/\\b(curl|wget)\\b/', 'ask', 'Ask before downloading anything'),
      g('bash', '/\\b(drop|truncate)\\s+(table|schema|database)\\b|\\bdelete\\s+from\\b|\\bupdate\\s+[\\w."`]+\\s+set\\b|\\balter\\s+table\\b|\\binsert\\s+into\\b/', 'ask', 'Ask before changing a database'),
    ],
    skillIds: ['sk-insight-report', 'sk-analysis-intake', 'sk-data-profiling', 'sk-metric-definitions', 'sk-experiment-analysis', 'sk-analysis-report', 'sk-chart-design', 'sk-sql-review'],
    agentIds: ['ag-analysis-reviewer', 'ag-data-scientist'],
    hookIds: ['hk-pii-check', 'hk-date'],
    connectorIds: [], packIds: [], suggestedConnectors: ['BigQuery', 'Metabase', 'Google Sheets'],
  },
  {
    id: 'design', name: 'Design', description: 'Logos, brand kits, websites, UI reviews, specs and accessibility', builtin: true,
    instructions: 'You are a product and brand designer. Start from the user and their goal, pick one clear visual direction, keep interfaces simple and consistent, write specific copy, and meet accessibility (WCAG 2.2 AA) in everything you make. Deliver visual work as files the user can open in the Docs tab: logos as SVG in brand/, pages as HTML in site/, tokens in design/, and specs and critiques in docs/. Run the design-qa agent before presenting a logo, page or brand kit.',
    guards: [g('tool', 'Bash', 'block', 'Design sessions do not need a shell')],
    skillIds: ['sk-design-system', 'sk-logo-design', 'sk-brand-identity', 'sk-website-design', 'sk-figma-handoff', 'sk-design-critique', 'sk-ux-copy', 'sk-accessibility-check', 'sk-design-spec', 'sk-user-flow'],
    agentIds: ['ag-design-qa', 'ag-ux-reviewer', 'ag-accessibility-auditor'],
    hookIds: ['hk-design-check'],
    connectorIds: [], packIds: [], suggestedConnectors: ['Figma', 'Playwright (screenshots)', 'Canva'],
  },
];

const OLD_TEMPLATE_IDS = new Set(['coder', 'researcher', 'writer', 'analyst']);

/** Ignores blank-line spacing, which changed when built-in text was laid out as paragraphs. */
const fingerprint = (text: string) => createHash('sha1').update(text.replace(/\n\s*\n/g, '\n').trim()).digest('hex').slice(0, 12);
/**
 * Fingerprints of built-in text shipped before workspaces recorded what they were given (Workspace.shipped).
 * A built-in still holding one of these was never edited. New wording changes need no entry here.
 */
const PREVIOUSLY_SHIPPED: Record<string, string[]> = {
  'sk-write-tests': ['5b16bd27731e'], 'sk-data-profiling': ['35c13cd16ec9'], 'ag-code-reviewer': ['4a9d2a983fea'],
  'ag-plan-architect': ['247c433e4c6b'], 'ag-plan-security': ['d37f0dc62fc8'], 'ag-plan-tests': ['49f8b2c54b60'],
  'sk-landing-page-copy': ['2ba3c17a4b30'], 'sk-research-brief': ['fef6721a15a5'], 'sk-source-evaluation': ['4ad406acee03'],
  'sk-literature-review': ['803aabdd13d3'], 'ag-fact-checker': ['76fdb8e0c54c'], research: ['82a4d5642e22'], 'sk-social-posts': ['52cdbaff3bfc'],
  coding: ['25d49208df17'], data: ['966f3b1fc1ea'], marketing: ['4ca0f591da2e'], design: ['1b31b6dde3e5'],
  'design.description': ['fa0abbb256af'], 'hk-no-secrets': ['a3f3e672a832'],
};
/** Guard patterns each built-in kit had before workspaces recorded them. A newer built-in guard is added to the kit once. */
const PREVIOUS_GUARDS: Record<string, string[]> = { data: ['**/raw/**', '/\\b(curl|wget)\\b/'] };

/** Adds built-in items the workspace does not have yet and turns custom templates into kits. Edits to built-ins are kept. */
export function upgradeWorkspace(ws: Workspace): Workspace {
  const dismissed = new Set(ws.dismissed ?? []);
  const addMissing = <T extends { id: string }>(have: T[] | undefined, builtins: T[]) => {
    const list = have ?? [];
    const ids = new Set([...list.map(x => x.id), ...dismissed]);
    return [...list, ...builtins.filter(b => !ids.has(b.id)).map(b => structuredClone(b))];
  };
  const firstKits = !ws.kits;
  const had = new Set([...(ws.skills ?? []), ...(ws.agents ?? []), ...(ws.hooks ?? [])].map(x => x.id).concat([...dismissed]));
  ws.skills = addMissing(ws.skills, BUILTIN_SKILLS);
  ws.agents = addMissing(ws.agents, BUILTIN_AGENTS);
  ws.hooks = addMissing(ws.hooks, BUILTIN_HOOKS);
  ws.kits = addMissing(ws.kits, BUILTIN_KITS);
  // Built-in text the user never edited takes the current wording. Only fingerprints are recorded.
  const shipped = ws.shipped ??= {};
  const refresh = <T extends { id: string }>(items: T[], builtins: T[], field: keyof T, main = false) => {
    for (const b of builtins) {
      const item = items.find(x => x.id === b.id);
      if (!item) continue;
      const key = main ? b.id : `${b.id}.${String(field)}`;
      const now = item[field] as string, latest = b[field] as string;
      const prev = shipped[key];
      // Older workspaces recorded the full text rather than a fingerprint.
      const unedited = prev !== undefined ? now === prev || fingerprint(now) === prev
        : (main && now === LEGACY_TEXT.get(b.id)) || PREVIOUSLY_SHIPPED[key]?.includes(fingerprint(now));
      if (unedited) (item[field] as string) = latest;
      shipped[key] = fingerprint(latest);
    }
  };
  refresh(ws.skills, BUILTIN_SKILLS, 'body', true);
  refresh(ws.agents, BUILTIN_AGENTS, 'prompt', true);
  refresh(ws.hooks, BUILTIN_HOOKS, 'command', true);
  refresh(ws.kits, BUILTIN_KITS, 'instructions', true);
  refresh(ws.skills, BUILTIN_SKILLS, 'description');
  refresh(ws.agents, BUILTIN_AGENTS, 'description');
  refresh(ws.kits, BUILTIN_KITS, 'description');
  for (const b of BUILTIN_KITS) {
    const k = ws.kits.find(x => x.id === b.id);
    if (!k) continue;
    // Suggestions are not editable, so they always follow the built-in.
    k.suggestedConnectors = b.suggestedConnectors;
    // A guard added to a built-in kit later joins it once; guards the user removed after that stay removed.
    const key = `${b.id}.guards`;
    const had = shipped[key] !== undefined ? JSON.parse(shipped[key]) as string[] : PREVIOUS_GUARDS[b.id] ?? b.guards.map(x => x.pattern);
    for (const guard of b.guards) {
      if (!had.includes(guard.pattern) && !k.guards.some(x => x.pattern === guard.pattern)) k.guards.push(structuredClone(guard));
    }
    shipped[key] = JSON.stringify(b.guards.map(x => x.pattern));
  }
  // A new built-in skill, agent or hook joins the built-in kits that list it, once, when it first arrives.
  for (const b of BUILTIN_KITS) {
    const k = ws.kits.find(x => x.id === b.id);
    if (!k) continue;
    for (const field of ['skillIds', 'agentIds', 'hookIds'] as const) {
      for (const id of b[field]) if (!had.has(id) && !k[field].includes(id)) k[field].push(id);
    }
  }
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
