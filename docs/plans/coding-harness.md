# Coding harness — plan

Reference: `chat-service/.claude/commands/dev-ticket.md`, which uses this flow:
branch → plan → **gate** → architect review → tests first (red) → implement (green) → quality gates (test / format / tsc, with retry limits) → code-review loop (max 2) → explicit `git add` + commit → push → **PR gate** → `gh pr create` → notify.

That file is a 568-line prompt, and the model is trusted to follow it. Invoke turns the same flow into **harness-enforced stages**:
- The server runs the checks and counts the attempts.
- The UI shows the stage the session is in.
- The gates are approval cards.

## Stages

`plan → (architect review) → (tests first) → implement → checks → review → commit → PR → done`

The session header shows a stage bar. Every stage after `plan` can be turned off per session.

## Phase 1 — Plan → approve → execute
- **Plan mode:** coding sessions start in plan mode, and the user can turn it off in New session.
- **Saving the plan:** on `ExitPlanMode`, the server saves the plan to `<folder>/.claude/plans/<yyyy-mm-dd>-<slug>.md`. This matches the convention chat-service already uses.
- **Plan card:** shows the rendered plan, which file it was saved to, and three buttons:
  - **Approve**
  - **Request changes**: the user's text goes back to Claude, and the session stays in plan mode.
  - **Reject**
- **Plan review, before the gate:** the plan reviewers (see Review panel) run in parallel before the user sees the plan. The card shows the plan with their notes and any revisions folded in. This needs one human gate, where dev-ticket needs two (6b and 6d).
- **Live checklist:** when Claude calls `TodoWrite`, the right panel's **Plan** tab shows a live checklist.
- **Tests first (TDD) toggle:** adds an instruction to write the failing tests, run them and confirm they fail before implementing.

## Phase 2 — Project profile
- Stored per folder (`ProjectProfile` in store.ts) and editable in the panel. Claude is told about it in the system prompt.
- Detection:

| Source | What it finds |
|---|---|
| `package.json` scripts (`test`, `lint`, `format`, `typecheck` / `type-check`, `build`) | check commands |
| lockfile | package manager |
| `tsconfig.json` with no typecheck script | typecheck = `npx tsc --noEmit` |
| `pyproject.toml` | pytest / ruff / mypy |
| `go.mod` | `go test ./...` / `go vet ./...` |
| `Cargo.toml` | `cargo test` / `clippy` / `fmt --check` |
| `Makefile` targets | check commands |
| `origin/HEAD`, else `development` or `main` | base branch |

- Example: chat-service is detected as `npm run test`, `npm run format`, `npx tsc --noEmit`, base branch `development`.
- New Session turns on "Load the folder's CLAUDE.md" by default for coding sessions.

## Phase 3 — Checks before "done"
- **Running the checks:** when a turn ends and files changed, the server runs the profile commands in order: test → format → typecheck → lint.
- **On failure:** the server sends a follow-up message with the failing command and the last 60 lines of output.
  - Retry limits match dev-ticket: tests 3, typecheck 2.
  - When the attempts run out, the session goes to the `blocked` state and shows a "Needs you" card.
- **Review:** once the checks pass, the code reviewers (see Review panel) run on `git diff <base>`.
  - Blocking findings are sent back to Claude, at most 2 loops.
  - All findings appear as a card with `file:line` references.
- **Panel:** shows a badge for each check (pass, fail or running), with the attempt count and the output.
- **Replaces:** the hard-coded `hk-tests` hook.

## Review panel (used in phases 1 and 3)

### Repo conventions (feeds both the coder and the reviewers)
- **Built per folder** and stored next to the project profile. Sources:
  - `CLAUDE.md` / `AGENTS.md` / `CONTRIBUTING.md`
  - lint and format configs (`.eslintrc*`, `.prettierrc*`, `ruff.toml`, `.editorconfig`)
  - commit style, from `git log -20`
  - test layout and framework
- **Short digest:** about 30 lines, made once by a cheap agent pass and editable by the user. It covers naming, error-handling pattern, layering (for example route → service → repo), how logging is done, how tests mock, and where files go.
- **Coder instruction:** "Before editing a file, read 1–2 neighbouring files and match them. The repo's way wins over general best practice."
- **Mechanical rules** (formatting, import order) are left to the linter and formatter in phase 3. Reviewers judge only what a tool cannot check.

### Plan reviewers (before the human gate, in parallel, read-only)

| Reviewer | Checks |
|---|---|
| Architect | right layer and files, fits existing patterns, API and data design, over-engineering, scope creep |
| Security | new inputs, auth and access checks, secrets, PII in logs, external calls, injection paths |
| Test strategy | every behaviour change has a test, edge cases and failure paths listed, existing tests that could break |

Each returns `PASS` or `CONCERNS`, plus a list of concerns and suggested plan edits. Claude merges them into the plan once. The user then sees one plan with a "Reviewed by" strip showing each verdict and the concerns it kept or dismissed, with reasons.

### Code reviewers (after checks pass, in parallel, read-only)

| Reviewer | Checks | Can block? |
|---|---|---|
| Correctness | logic bugs, edge cases, error handling, races, silent failures, matches the approved plan | yes |
| Security | same list as the plan reviewer, applied to the real diff | yes (critical or high) |
| Conventions | follows the repo-conventions digest, CLAUDE.md, and neighbouring files | yes, for a clear rule break |
| Readability | naming, function size, nesting, dead code, comments that explain *why* | no, but always flagged on the findings card |
| Efficiency | algorithmic complexity on realistic input sizes, N+1 queries, I/O or awaits inside loops, repeated work | only for asymptotic or I/O problems |

- **Priority order** (the merge step uses it to settle conflicts): correctness > security > conventions > readability > efficiency.
  - Readability beats micro-optimisation.
  - Efficiency findings must name the input size and the cost, such as "O(n²) over all members" or "1 query per message". Otherwise they are dropped.
- **Merge step:** removes duplicates, applies the priority order, and drops findings that do not cite `file:line` with evidence. Only blocking findings go back to Claude. The rest are shown as optional suggestions that the user can send back with one click.

### Cost control
- **Size and risk decide** how many reviewers run.

| Change | Reviewers |
|---|---|
| Small diff (< ~80 lines, no risky paths) | one combined reviewer with all five checks |
| Larger diff, or one that touches auth, payments, DB migrations, network or crypto paths | the specialist reviewers |

  The risky-path globs are editable in the project profile.
- Reviewers get the diff, the plan and the conventions digest, not the whole conversation.
- Reviewers use the most capable model (Opus) at high effort by default, for both plan and code review. This can be changed per kit.
- The reviewers are ordinary library agents, so the user can edit them. The kit holds `planReviewerIds`, `codeReviewerIds` and a blocking-severity threshold.

## Phase 4 — Branch / worktree, Changes, commit, PR
- **New Session options:**
  - "New branch `feat/<slug>`". If the branch name is taken, add `-<n>`. If the working tree is dirty, refuse and list the dirty files.
  - "Separate worktree" (opt-in): `git worktree add ~/.invoke/worktrees/<repo>-<slug> -b feat/<slug>`. The session runs in the worktree.
  - When the session is deleted, Invoke asks whether to remove the worktree.
- **Changes tab:**
  - Lists the files that differ from the base branch, each with a unified diff.
  - Revert a single file, or revert all of the session's changes.
  - Checkpoints link to this list.
- **Commit card:**
  - Shows the changed files as checkboxes and a conventional commit message from Claude, which the user can edit.
  - Stages files with an explicit `git add <files>`, never `git add .`.
  - If a pre-commit hook fails, the fix goes into a new commit; Invoke never amends.
- **PR card:**
  - Shows the base branch, title and body (summary, files table, tests, risks).
  - Push runs `git push -u` and never force-pushes.
  - `gh pr create` runs only after the user clicks the button.
  - Reviewers come from CODEOWNERS when the file exists.

## Later (not in v1)
- Start a session from a ticket: paste a ClickUp or Linear ID, the ticket is fetched as the first prompt, and Invoke posts back the PR link or an error comment, as dev-ticket does.

## Touch points
- `shared/types.ts`
  - `ProjectProfile`
  - `Session.pipeline`: stage, planPath, gates[], attempts, branch, worktree
- `server/`
  - new `profile.ts` (profile and conventions digest), `pipeline.ts` (checks), `review.ts` (parallel reviewers, merge, loop), `git.ts` (branch, worktree, diff, commit, PR)
  - `library.ts`: builtin reviewer agents (architect, plan-security, test-strategy, correctness, security, conventions, readability, efficiency, combined)
  - hooks in `sessions.ts` (ExitPlanMode, turn end)
  - routes in `index.ts`
- `web/`
  - Plan card and stage bar in `Chat.tsx`
  - Plan, Checks and Changes tabs in `RightPanel.tsx`
  - New Session options
