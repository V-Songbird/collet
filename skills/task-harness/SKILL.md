---
name: task-harness
description: >-
  Mounts the collet harness into a project — the task ledger, the rules block
  in AGENTS.md/CLAUDE.md/.cursor/rules, and the checks directory — or reports
  on a project that already has one. Use when asked to set up a harness,
  guardrails, scope enforcement or session continuity for a repository, to
  adopt collet, or to see what the current task is, what it may touch, and
  what a session is not allowed to touch. ONLY on an explicit request, never
  from ordinary project work, from a new or empty repository, or from "set up
  this project". Not for writing a new check, which the check-writer skill
  does.
compatibility: Requires Node 22 or later and git.
---

# Task harness

**Prose is read, a hook is executed, and a check that has never been shown to fire is not a check.**

Batch independent repository reads in a single parallel turn; do not read this plugin's `README.md` or copy progress checklists into your reply.

## 1. Gather facts from the project first, then ask only what is missing

Read the project's `README.md`, manifest/test config, `AGENTS.md`/`CLAUDE.md`, `ROADMAP.jsonl`/`.foreman/`, and recent `git log` in parallel. **Never read outside the project root** (sibling projects included). Ask the person only what the project's own files and their prompt have not already answered:

1. One-line project description and runtime.
2. First task and the command that proves it works (`echo ok` is not an accept command; if none exists yet, say so instead of inventing one).
3. Actions that must never happen without asking (`deploy`, `spend`, `publish`, `delete`, `install`).
4. Optional source-pattern check bundle (`javascript-typescript`, `python`, `go`, `rust`, `jvm`, `dotnet`). From `catalogue/<id>.json` in the plugin root, read only `title`, `example` and `gapNotes` (never fixture bodies or internal ids in prose); show one short example and one plain limit per class. Whole bundle or none for now (`type-widened-to-any` is opt-in via `--with javascript-typescript.type-widened-to-any`). Never offer unsupported languages or imply compiler/linter installation.
5. Project conventions (one sentence each; leave `conventions: []` if none exist).

**Derive task scope from the code**, never from the task title or a roadmap's `planned_touches`. Read the touched modules and their imports. `task.mjs add` and `widen` automatically close relative imports one level deep (up to 12 added files) for JavaScript/TypeScript, Python (`from .mod import ...`), and Rust (`mod name;`); list other languages' dependencies explicitly.

## 2. Coexisting with Foreman (`ROADMAP.jsonl` or `.foreman/`)

When either exists, the planning tool owns the plan and collet enforces the session boundary. Do not edit `ROADMAP.jsonl` or `.foreman/` from this skill.
- Pass `--foreman <id>` on `task.mjs add` when working a Foreman entry (records the id on the task without changing scope).
- On a passing `close` of a linked task, collet prints the `roadmap.js update-status` command (`awaiting_acceptance`) and prints `--unverified` and `--left-out` for the entry's notes instead of appending to `.collet/unverified.md`. Unlinked tasks append both to `.collet/unverified.md`.

## 3. Mount, configure, open, and prove

Resolve `<plugin root>` from `${CLAUDE_PLUGIN_ROOT}` on Claude Code, or `../../` from this `SKILL.md` on Codex and Antigravity. On Antigravity, always pass the user-named project root as `Cwd` on `run_command` (ask first if no project root was named).

```bash
node "<plugin root>/scripts/mount.mjs" <project-directory> --accept "<accept-command>"
```

- Add `--checks` when the bundle was chosen (and repeatable `--edition <id>` for subpackages or subsets; `--edition` requires `--checks`). If `--checks` refuses for no supported language, report that refusal and do not silently retry without `--checks`.
- Add `--ask-first "<item>"` per item from question 3. On Claude Code only, when `ask_first` has concrete shell commands, propose paired `Bash(...)` and `PowerShell(...)` rules, warn that headless runs stop at `ask` prompts, and pass only confirmed rules via `--ask-rule "<rule>"` (stored in project `.claude/settings.json`; never touch user settings, `.claude/settings.local.json`, Codex, or Antigravity configs).
- `mount.mjs` writes the rules block to `AGENTS.md`, to an existing `CLAUDE.md` only when it does not import `AGENTS.md` (**never create a new `CLAUDE.md`**), and to `.cursor/rules/collet.md` when `.cursor/` exists. Re-runs refresh collet's scripts (keeping edited `.collet/source.mjs` with a notice, plus `config.json`, `unverified.md`, and existing checks) and prove checks against fixtures.

Fill in `project` and `conventions` in `.collet/config.json` (tasks refuse `REPLACE ME` in `project` or `accept`), open the first task, and run proof:

```bash
node .collet/task.mjs add --title "..." --why "..." --scope "src/cli.mjs,test/**"
node .collet/task.mjs status
node .collet/checks/run.mjs
```

Report the exact count of bundle checks that caught their violation and passed their near miss separately from `scope`. Any failing check lands in `.collet/checks/discarded.json` (which records failure and does **not** disable the check — say setup failed if any fail).

## 4. State limits and stop

**Stop after mounting and proving** — do not execute the newly opened task, and state that mounted files are left uncommitted for the person to review (the first task can still close before committing them). State plainly:
- **Session vs close coverage**: `Write`, `Edit` and `MultiEdit` run checks live; shell writes, Codex patches, Antigravity edits and notebooks are caught by the working-tree check at `close` (`--live --strict`), where missing baselines or skipped checks keep the task open, and JS skip/focus checks cover direct Jest/Vitest/`node:test` inline options while count-based `HEAD` diffs can miss 1-for-1 replacements. Mount installs no Git hooks.
- **Guard scope**: binds only while a task is open; out-of-scope writes warn during the session and fail `close` unless `refuse_out_of_scope_writes` is `true` in `.collet/config.json` (`.collet/off` silences session hooks while CLI checks still run).
- **Green accept != code review**, and **prose rules alone are weak** — the hook and `close` command are what hold.

## Reporting an existing harness

Run `node .collet/task.mjs status` and report directly from the ledger (open task, scope, accept command, widenings, recent refusals), whether hooks are actually wired, and whether `.collet/off` is present.
