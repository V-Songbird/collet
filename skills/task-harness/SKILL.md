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
- Run `node "<plugin root>/scripts/collet.mjs" bind <foreman-id> [--scope "<paths>"] [--accept "<cmd>"] [--json]` to bind an open task directly to a Foreman entry (reads `ROADMAP.jsonl` without editing it; pulls `title`, `why`, `planned_touches`, and Format-2 `verify` when present), or pass `--foreman <id>` on `add`.
- On a passing `close` of a linked task, collet prints the `roadmap.js update-status` command (`awaiting_acceptance`) and prints `--unverified` and `--left-out` for the entry's notes instead of appending to `.collet/unverified.md`. Unlinked tasks append both to `.collet/unverified.md`.

## 3. Zero-Mount task control (default) or optional repo mount

Resolve `<plugin root>` from `${CLAUDE_PLUGIN_ROOT}` on Claude Code, or `../../` from this `SKILL.md` on Codex and Antigravity. On Antigravity, always pass the user-named project root as `Cwd` on `run_command` (ask first if no project root was named).

**Collet 1.0 Zero-Mount runs directly from the plugin with zero template files copied into the repository:**

```bash
node "<plugin root>/scripts/collet.mjs" add --title "..." --why "..." --scope "src/cli.mjs,test/**" --accept "<accept-command>" --json
node "<plugin root>/scripts/collet.mjs" bind <foreman-id> --json
node "<plugin root>/scripts/collet.mjs" status --json
node "<plugin root>/scripts/collet.mjs" check --live --strict --json
node "<plugin root>/scripts/collet.mjs" widen --add <path> --why "<reason>" --json
node "<plugin root>/scripts/collet.mjs" close --left-out "..." --unverified "..." --json
node "<plugin root>/scripts/collet.mjs" drop --why "<reason>" --json
```

All commands emit deterministic `{ ok, code, file, line, message, fix_hint }` JSON with `--json`. Only `.collet/ledger.jsonl` is written when a task is opened or bound; live anti-shortcut language checks from all 6 plugin bundles run automatically on Claude Code (`Write`/`Edit`/`MultiEdit`), Codex (`apply_patch`), and Antigravity (`write_file`/`edit_file`).

**Optional legacy mount** (only when the person explicitly wants committed `.collet/` scripts, `AGENTS.md` rules block, or Claude Code `ask` rules):

```bash
node "<plugin root>/scripts/mount.mjs" <project-directory> --accept "<accept-command>"
```

- Add `--checks` when committing a language bundle (and repeatable `--edition <id>` for subpackages or subsets; `--edition` requires `--checks`). If `--checks` refuses for no supported language, report that refusal and do not silently retry without `--checks`.
- Add `--ask-first "<item>"` per item from question 3. On Claude Code only, when `ask_first` has concrete shell commands, propose paired `Bash(...)` and `PowerShell(...)` rules, warn that headless runs stop at `ask` prompts, and pass only confirmed rules via `--ask-rule "<rule>"` (stored in project `.claude/settings.json`; never touch user settings, `.claude/settings.local.json`, Codex, or Antigravity configs).
- `mount.mjs` writes the rules block to `AGENTS.md`, to an existing `CLAUDE.md` only when it does not import `AGENTS.md` (**never create a new `CLAUDE.md`**), and to `.cursor/rules/collet.md` when `.cursor/` exists. Re-runs refresh collet's scripts (keeping edited `.collet/source.mjs` with a notice, plus `config.json`, `unverified.md`, and existing checks) and prove checks against fixtures.

Report the exact count of checks that caught their violation and passed their near miss. Any failing check in a mounted repo lands in `.collet/checks/discarded.json` (which records failure and does **not** disable the check — say setup failed if any fail).

## 4. State limits and stop

**Stop after opening and proving** — do not execute the newly opened task, and state that any created files are left uncommitted for the person to review. State plainly:
- **Live 3-host coverage**: Anti-shortcut language checks run live from the plugin across Claude Code (`Write`/`Edit`/`MultiEdit`), Codex (`apply_patch`), and Antigravity (`write_file`/`edit_file`, plus legacy file tools). Shell writes and notebooks are caught by the working-tree check at `close` or `check --live --strict`, where missing baselines or skipped checks fail closed.
- **Guard scope**: Anti-shortcut checks stay always-on unless `.collet/off` is present; scope enforcement binds while a task is open and refuses out-of-scope writes by default (`refuse_out_of_scope_writes: false` in `.collet/config.json` opts into warn-only). Use `drop --why "<reason>"` to abandon a task cleanly.
- **Green accept != code review**, and **prose rules alone are weak** — the hook and `close` command are what hold.

## Reporting an existing harness

Run `node "<plugin root>/scripts/collet.mjs" status --json` (or `node .collet/task.mjs status` in a mounted repo) and report directly from the ledger (open task, scope, accept command, widenings, recent refusals), whether hooks are actually wired, and whether `.collet/off` is present.
