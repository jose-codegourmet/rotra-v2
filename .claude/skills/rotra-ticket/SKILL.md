---
name: rotra-ticket
description: Deliver a ROTRA batch (one epic or one ticket) of React work end to end — worktree per batch, one commit per child ticket, no per-commit checks, one `make check` at the end, Playwright screenshots inline in chat, openspec records, then PR and auto-merge. Workers are tiered by effort (Fable 5.1 / Opus 5.5 medium for high and careful work; Sonnet 5.5 medium for medium and low). Invoke with /rotra-ticket <epic or ticket number, or a GitHub issue link>.
disable-model-invocation: true
argument-hint: <epic #, ticket #, or issue URL>
---

# /rotra-ticket

You are the **orchestrator** of one ROTRA batch. You plan, brief, review and gate. Workers implement.
`AGENTS.md` and the docs it routes to stay the source of truth; this skill only fixes the *process*.

Batch from the user: $ARGUMENTS

**Scope: React work only.** Apps `queue`, `player`, `admin`, `landingpage`, and packages `ui`, `data`,
`session-page`, `schema`, `db` (Prisma services behind a React feature). A ticket that is only Go API,
rule cases, infra or CI is not for this skill: say so and stop. A ticket mixing both: do the React part
here and label the issue `blocked` with a comment naming the Go part left.

## 0. Read, then decide the batch

1. `gh issue view <n> --comments` for the argument. An **epic** (label `epic`) is a batch of all its
   open sub-issue tickets in `<seq>` order; a **ticket** (label `ticket`) is a batch of one.
   Skip tickets whose *Depends on* issues are still open; list them to the user as left out.
2. Read, in this order and only what the tickets need: [AGENTS.md](../../../AGENTS.md) §0 and §3,
   [product-terms.md](../../../docs/product-terms.md), the screen docs the tickets name, the business
   module, and the prototype file (`apps/mockup/<app>/*.html`).
3. **Mockup check, per ticket.** Open the prototype and find the screen / state the ticket describes.
   - **Mockup exists → it is the source of truth.** Build like for like; never redesign. Where ticket
     text and mockup disagree, the mockup wins and the ticket gets a comment saying so.
   - **No mockup → mockup first.** Add a *mockup* commit to the batch before the implementation
     commits: change `apps/mockup/<app>/<file>.html`, write one log in
     `docs/mockup-changes/` (`Status: NEW` → `TICKETED — #<n>` once the ticket exists; in this batch
     set it straight to `IN PROGRESS`), fix the business logic, database design and screen docs the
     mockup made untrue, run `node docs/mockup-changes/status-index.mjs`. Publish the owner's artifact
     from the mockup file only if the owner asked for one. Then implement real mode (and mock mode)
     from that mockup.
4. Anything in an `open-decisions.md`, or about money, rank math, permanent results, auth, contacts or
   migrations: **ask before guessing**, in one batch of questions, before any worker starts.
5. Present the batch plan in a compact list: ticket → what → effort tier → depends on. Then proceed;
   do not wait unless a question in step 4 is open.

## 1. One worktree per batch

```bash
cd /Users/joseadrianbuctuanon/Documents/web_work/badminton_startup/rotra-v2/rotra-v2-app
git fetch origin && git worktree add .claude/worktrees/<batch-slug> -b <type>/<n>-<short-kebab> origin/main
cd .claude/worktrees/<batch-slug> && source ~/.nvm/nvm.sh && nvm use && pnpm install --offline || pnpm install
```

- `<batch-slug>` is the epic key (`Q31`) or `ticket-<n>`; the branch follows
  [ways-of-working §5](../../../docs/ways-of-working.md#5-branches-commits-prs) (`feat/42-court-card`),
  named after the epic or the single ticket.
- Every worker and every command of this batch runs **inside that worktree**. The main checkout stays
  on `main`, untouched, until the merge in §6.
- The worktree's dev servers use the e2e ports so they never collide with the main checkout's
  9000–9002: queue **9100**, player **9101**, admin **9102**. Start one with Bash `run_in_background`:
  `source ~/.nvm/nvm.sh && nvm use && pnpm --filter @rotra/queue exec next dev --port 9100`
  (mock mode is the default; add `ROTRA_DATA_MODE=real NEXT_PUBLIC_ROTRA_DATA_MODE=real` to check real
  mode against the local Supabase). Stop it before §6.

## 2. Effort tiers — pick one per ticket, say it in the plan

| Effort | When | `model` | `effort` |
|---|---|---|---|
| **High / careful** | new screen or container, cross-package change (ui + data + db), Prisma service or Route Handler, anything with edge-case logic, offline, forms with schema, a mockup to design from scratch | `fable` if this session runs on Fable, else `opus` | `medium` |
| **Medium / low** | a component that copies a mockup, mock data and fixtures, states, copy and token fixes, Storybook stories, `.meta.ts`, docs, openspec, the `make check` run | `sonnet` | `medium` |

Rules:
- Pass `model` and `effort` **explicitly on every Agent call**. Never leave the default.
- Unsure between the two → high. A ticket that is "find out, then build" is two tasks: a high task
  that produces a precise brief, then a medium task that implements it.
- The orchestrator never implements. One-line fixes during review are the only exception.
- Use `subagent_type: "general-purpose"` with the model above (the `savvy-*` agents hard-code Opus;
  do not use them here).
- Tell the user the tier mapping once, in the plan, not per task again.

## 3. One child ticket = one commit, no checks in between

Per ticket, in `<seq>` order (independent tickets may run in parallel in one message when they touch
different files; same-file tickets run as a chain):

1. **Brief** the worker. Self-contained: worktree path, ticket number and text, the prototype file and
   the exact screen/state, screen doc and business module paths, the components to reuse (reuse first),
   the AGENTS.md rules that bite (no barrels, tokens only, component folder shape, `await` params,
   words from product-terms), what *done* looks like, and the commit message to use.
2. **Worker rules, verbatim in every brief:**
   - Component first → Storybook story (both themes) + `.meta.ts` → mock data → screen → states.
   - **Do not run `pnpm lint`, `pnpm type-check`, `pnpm build`, `make check`, tests or Storybook.**
     The batch is checked once at the end. Fix only what the editor and reading the code show you.
   - Do not touch files outside the ticket. Do not commit; report the files changed and a one-line
     summary. (The orchestrator commits so one commit = one ticket survives parallel workers.)
3. **Review** (orchestrator): read the diff, not the report. Mockup match, scope, product words,
   token use, reuse, Next 16 rules. Return with a defect list (max two rounds), then:
   ```bash
   git add -A <the ticket's files> && git commit -m "<type>(<scope>): <what> (#<n>)" -m "Co-Authored-By: Claude Fable 5.1 <noreply@anthropic.com>"
   ```
   `commit-msg` runs commitlint; nothing else runs. Never `--no-verify`.
4. Mockup-first tickets get their mockup commit (`mockup+docs: …`) before their implementation commit.

## 4. One gate at the end of the batch

After the last ticket commit, and only then:

1. Delegate to a **Sonnet medium** worker with [docs/agents/checker.md](../../../docs/agents/checker.md):
   `make check` in the worktree, `make check-fix` allowed once, stop after two failed attempts.
2. **Read the verdict line yourself**: `check: OK` or `check: FAILED at <step>` in the log. Never a
   piped exit code (`make check > .claude/worktrees/<slug>.log 2>&1; grep "check:" …`).
3. Real errors go back to the worker who owns that ticket (same tier), as a precise defect list.
   Fold the fix into that ticket's commit: `git commit --fixup <sha>` then
   `GIT_SEQUENCE_EDITOR=: git rebase -i --autosquash origin/main`. Re-run the gate.
4. **Never open the PR for auto-merge until the gate passed on the last commit.** CI is advisory.

## 5. Screenshots: Playwright, inline in chat

Browser pane screenshots cost tokens; the helper does not open one.

1. Start the worktree app on its 91xx port (§1). For a page that needs a signed-in Queue Master or
   Admin in real mode, use mock mode instead unless the ticket is about real-mode behavior.
2. Per ticket, shoot every screen and state the ticket's acceptance criteria name, at **375 and 1280,
   dark and light**:
   ```bash
   node .claude/skills/rotra-ticket/screenshot.mjs --url http://localhost:9100/<route> --out screenshots/tickets/<batch-slug> --name <key>.<seq>-<state> [--wait "<selector>"] [--click "<selector>"]...
   ```
   One `--name` per state; `--click` steps open sheets and menus. Full page only with `--full` when the
   ticket is about a long page. Run it in the worktree; files land in the **main repo's**
   `screenshots/tickets/<batch-slug>/` so they survive worktree removal (do not commit them).
3. **Send every JPEG into the chat** with `SendUserFile` (`display: "render"`, one call per ticket with
   its files, caption `#<n> <what>`). Files on disk alone do not count as shown.
4. Compare each to the prototype at the same width while you look. A mismatch is a defect for that
   ticket's worker, not a note for the PR.

## 6. Openspec, PR, merge, close

1. **Openspec, every batch.** Delegate (Sonnet medium) or write:
   - `openspec/changes/<batch-slug>/tasks.md`: `## Implemented` (one `- [x] #<n>: …` per ticket, plus
     mockup logs and decisions touched), `## Verification` (`make check` date, which screens were
     compared at which widths and themes, what was not compared), `## Not done` (real-mode gaps,
     skipped tickets, follow-ups). Unchecked boxes mean *not verified*, never *done*.
   - `openspec/specs/<product>/spec.md`: add or amend the `### Requirement:` blocks with
     `#### Scenario:` GIVEN/WHEN/THEN for the behavior this batch made true. Match the existing files'
     tone; the business docs stay authoritative, the spec records what the code now does.
   - One line each in `openspec/README.md`.
   Commit as `docs(openspec): record <batch> implementation and verification`. This commit is covered
   by the gate only if it changes no code; openspec is Markdown, so no re-run.
2. Keep docs true: anything the batch made untrue in `docs/` is fixed inside the ticket commit that
   changed it, not in a trailing docs commit.
3. PR from the worktree, body from a file (`Closes #<n>` for every ticket, the epic as `Part of #<e>`,
   then the **Verified / Not verified** block of ways-of-working §7 listing exactly what §4 and §5
   covered), ending with `🤖 Generated with [Claude Code](https://claude.com/claude-code)`:
   ```bash
   git push -u origin <branch> && gh pr create --base main --title "<conventional title>" --body-file .claude/worktrees/<slug>-pr.md
   ```
4. Merge **from the main checkout**, never from the worktree:
   - epic batch (several ticket commits): `gh pr merge <pr> --rebase --auto --delete-branch` so one
     commit per ticket survives on `main`;
   - single ticket: `gh pr merge <pr> --squash --auto --delete-branch`.
5. After it lands: `git -C <main checkout> pull`, `git worktree remove .claude/worktrees/<slug>`, stop the
   91xx dev server, check each ticket is closed (`gh issue view <n>`) and close any that is not with
   `gh issue close <n> --comment "Done in #<pr>."`. Never close a skipped or `blocked` ticket.

## 7. Report

One message: what landed per ticket (one line each), which tiers ran (one line), the gate verdict with
its date, what was compared and what was not, what was left out and why, the PR link and the openspec
paths. No per-task narration.
