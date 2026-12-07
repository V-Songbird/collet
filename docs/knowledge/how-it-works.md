---
type: knowledge
summary: "How Collet keeps a session inside one task: running directly from the installed plugin, live 3-host anti-shortcut guards, scope by imports, opening, closing and dropping tasks, binding Foreman entries, optional repo mounting and language checks; read to predict what Collet will allow, refuse or report."
related_files:
  - README.md
  - hooks/guard.js
  - hooks/post-tool.js
  - hooks/session-start.js
  - hooks/handoff.js
  - hooks/stop.js
  - scripts/collet.mjs
  - scripts/mount.mjs
  - templates/task.mjs
---

# How Collet works

This page says what Collet does to a coding session, part by part. It is for a user who wants to predict what Collet will allow, refuse or report. The short form is in the README, under [What does it do?](../../README.md#what-does-it-do).

## Contents

- [What you can do](#what-you-can-do)
- [The mechanism](#the-mechanism)
- [Private records and Collet's own writes](#private-records-and-collets-own-writes)
- [Optional repository mount](#optional-repository-mount)
- [Permission prompts on Claude Code](#permission-prompts-on-claude-code)
- [Open, close and drop tasks](#open-close-and-drop-tasks)
- [Alongside a planning tool](#alongside-a-planning-tool)
- [Language checks](#language-checks)

## What you can do

Collet runs directly from the installed plugin via `scripts/collet.mjs` with no setup files copied into your project. Every command accepts `--root <dir>` and `--json` for deterministic `{ ok, code, file, line, message, fix_hint }` output. Projects that also ran an optional mount can use `node .collet/task.mjs` for task commands.

| You want to | What to type |
| --- | --- |
| Inspect the open task and active language editions | `node "<plugin root>/scripts/collet.mjs" status [--json]` |
| List every task | `node "<plugin root>/scripts/collet.mjs" list [--json]` |
| Open a task | `node "<plugin root>/scripts/collet.mjs" add --title "..." --why "..." --scope "src/cart.mjs,test/**" --accept "npm test" [--json]` |
| Bind a task directly to a Foreman entry | `node "<plugin root>/scripts/collet.mjs" bind <foreman-id> [--scope "..."] [--accept "..."] [--json]` |
| Add a file the open task needs | `node "<plugin root>/scripts/collet.mjs" widen --add <path> --why "<reason>" [--json]` |
| Close the task | `node "<plugin root>/scripts/collet.mjs" close --left-out "..." --unverified "..." [--json]` |
| Cancel an active task with a reason | `node "<plugin root>/scripts/collet.mjs" drop --why "<reason>" [--json]` |
| Prove the checks still catch what they claim | `node "<plugin root>/scripts/collet.mjs" check [--json]` |
| Check the working tree against the open task | `node "<plugin root>/scripts/collet.mjs" check --live --strict [--json]` |
| Print a one-line CLI status bar summary | `node "<plugin root>/scripts/collet.mjs" statusline` |

These two go to the assistant:

| You want to | Claude Code | Codex | Antigravity |
| --- | --- | --- | --- |
| Open a task, report status, or run an optional mount | `/collet:task-harness` | `$task-harness` | `/task-harness` |
| Add a custom check for a recurring mistake | `/collet:check-writer help me catch skipped tests` | `$check-writer` | `/check-writer` |

Every session knows its task, its files and how the task ends. A task cannot close while a change outside its files stands, and finished means a command passed, not that a summary says so. Add a custom check when a mistake repeats.

## The mechanism

Collet runs directly from the installed plugin without copying template scripts into your project. Only `.collet/ledger.jsonl` is written when you open or bind a task. A task names its allowed files and acceptance command, and `close` checks the working tree against the task before running that command.

- **Finished is not an opinion.** Closing runs the accept command itself. A non-zero exit leaves the task open.
- **Out-of-scope edits are refused live by default.** While a task is open, the guard blocks writes outside the task's allowed files right away (`refuse_out_of_scope_writes` defaults to `true`). Setting `refuse_out_of_scope_writes` to `false` in `.collet/config.json` switches to warn-only mode, letting writes proceed with a note and failing at `close`. The harness's own files and anti-shortcut checks refuse either way.
- **Anti-shortcut checks stay always on across all three hosts.** Live source checks from all six language bundles—plus net test-deletion checks against `HEAD` and any admitted custom checks in `.collet/checks/*.mjs`—run directly from the plugin on Claude Code (`Write`, `Edit`, `MultiEdit`), Codex (`apply_patch`), and Antigravity (`write_file`, `edit_file`, and legacy file tools), even when no task is open (unless `.collet/off` is present).
- **Premature completion stops at turn end.** While an open task has unclosed working-tree changes, `Stop` (plus `TaskCompleted` on Claude Code and `SubagentStop` on Codex) holds completion once per working-tree digest until `close` runs, while staying silent when no task is open or on read-only follow-up turns.
- **Verification steps track the current working tree.** Observed shell runs of an open task's accept steps are sealed to the Git working-tree digest; any later edit marks earlier test runs `stale`, and `close` records a proof receipt with verified steps, blocked shortcut targets and prior failed close attempts.
- **The guard reads what it can read with certainty.** File tools, Codex patches and these shell forms: redirects, `cp`, `mv`, `rm`, `tee`, `sed -i` and the common PowerShell cmdlets. It also reads `rm -rf` on a directory.
- **JavaScript, TypeScript, Python and Rust imports expand the list.** Name the module that owns the behaviour, and Collet adds its relative imports (`import`/`require`, Python `from .mod import …` and Rust `mod name;`), one level deep, with a reason for each. It stops after 12 added files, so check a module with more imports yourself. For other languages, derive the scope by reading the code.
- **Covered means caught.** Every check ships with a planted mistake and a near miss, a lookalike it must leave alone. A failed pair is reported and never counted as coverage.
- **Closing needs the scope held and the command green.** It first checks the changed files against the task, including untracked ones, against the Git baseline, then runs the accept command. Either half failing leaves the task open, and a check that cannot run also prevents closing.
- **Dropping ends a task cleanly.** When priorities change, `drop --why "<reason>"` closes the active task as dropped in `.collet/ledger.jsonl` without requiring a passing accept command.

With hooks active, Claude Code, Codex and Antigravity receive the open task at startup, guard recognized writes, track verification step runs on open tasks and block premature turn completion while unclosed changes stand; Claude Code and Codex also write a handoff before compaction so a compacted session keeps the open task, and Antigravity renders an inline summary card when open-task verification state changes.

## Private records and Collet's own writes

Collet's own state writes are not task changes: `.collet/` and any optional mount's rules block between its markers in `AGENTS.md`, `CLAUDE.md` or `.cursor/rules/collet.md`. A task can therefore close before you commit `.collet/`. A planning tool's `ROADMAP.jsonl` and `.foreman/` do not count either. Any other change outside the scope keeps the task open, including your own text in those files.

A write under `docs/tasks/`, `docs/decisions/`, `docs/knowledge/private/` or `docs/apis/private/` is a private record, not a task change, when Git ignores the path and holds no tracked file there. Some names stay refused ignored or not: any path with a name that starts with a dot, any `AGENTS*.md` or `CLAUDE*.md`, and any name that holds a colon or ends in a dot or space.

## Optional repository mount

Most projects need no repository mount: Collet runs directly from the installed plugin via `scripts/collet.mjs`, including custom project checks in `.collet/checks/*.mjs` admitted with `collet.mjs check`. Run `scripts/mount.mjs` only when you explicitly want committed `.collet/` template scripts, an `AGENTS.md` rules block, or Claude Code `permissions.ask` rules.

Ask the session to open a task or mount the harness using your host's invocation:

| Host | Request |
| --- | --- |
| Claude Code | `/collet:task-harness` |
| Codex | `$task-harness` |
| Antigravity | `/task-harness` |

When you choose to mount, the skill establishes your project details, first task, scope and real acceptance command before writing `.collet/`, filling in `.collet/config.json`, adding the rules block, opening the task and reporting the fixture check results, stopping before performing the task itself. When you run `mount.mjs` directly, fill in `.collet/config.json` first: `node .collet/task.mjs` cannot open a task while the `project` line or the `accept` command is still a placeholder.

The rules block always goes into `AGENTS.md`. It also goes into `CLAUDE.md` when that file exists, and into `.cursor/rules/collet.md` when `.cursor/` exists. The mount never creates a `CLAUDE.md`. A `CLAUDE.md` that imports `AGENTS.md` with an `@AGENTS.md` or `@./AGENTS.md` line outside a code block or code span gets no copy, because it already loads the block from there. A block an earlier mount left in it is emptied down to its markers, and the text around them is kept.

The mount reads Markdown approximately. An `@AGENTS.md` inside a code block it does not recognize, such as a fence nested in a list item or indented code behind blockquote markers, still counts as the import. An unclosed fence in a list item, or a fence inside an HTML block, can hide an import that the host would count.

A second mount refreshes Collet's own scripts: `task.mjs`, `state.mjs`, the check runner and the built-in scope check with its examples. Your `config.json`, `unverified.md` and your own checks are kept, and so is a `source.mjs` you edited. To take this version's fixes to an edited `source.mjs`, remove it and mount again. The rules block is replaced and your text around it is left alone.

Commit what lands in `.collet/`: its `.gitignore` already leaves out what is derived or belongs to your machine. The mount installs no commit or push hook and no CI workflow.

On Claude Code, the skill can also offer permission ask rules for each `ask_first` item with a clear command, such as `Bash(npm publish *)` and `PowerShell(npm publish *)`. A rule guards only the shell tool it names, so both are offered and you confirm each one. The mount adds the rules you confirm to `permissions.ask` in the project's `.claude/settings.json`, keeping everything already there. With no confirmed rule it writes no settings file. It never touches your user settings, `.claude/settings.local.json` or another host's configuration. A headless run cannot answer the prompt such a rule raises, so the host refuses the matching command there.

A project that mounted Collet keeps its own copy of the scripts until you mount again, also after you update the plugin.

## Permission prompts on Claude Code

Claude Code's Auto permission mode lets a classifier answer most permission prompts. To answer each tool call yourself, including `widen`, `close` and `drop`, start with `claude --permission-mode manual`. Answering No to a prompt ends the turn at once until you send a message.

## Open, close and drop tasks

Run task commands from the project directory (or pass `--root <dir>`). For a project containing `src/cart.mjs`:

```shell
node "<plugin root>/scripts/collet.mjs" add --title "Round the cart total" --why "Prices show three decimals" --scope "src/cart.mjs" --accept "npm test"
node "<plugin root>/scripts/collet.mjs" close --left-out "currency formatting" --unverified "nobody ran this against real prices"
node "<plugin root>/scripts/collet.mjs" drop --why "Superseded by pricing rewrite"
```

`add` prints the open task, its scope and the accept command, writing only `.collet/ledger.jsonl`. Reads outside the scope are always allowed. `close` requires the `--left-out` and `--unverified` lines; it records them in the task ledger and appends them to `.collet/unverified.md` for unlinked tasks. `drop` requires `--why` and records the task as dropped so you can move on cleanly. Add `--json` to any command for structured `{ ok, code, file, line, message, fix_hint }` output.

When a guard refuses a write, it names the path and the remedy that fits the refusal:

- For a file the stated task needs, widen the task with a recorded reason. Ask the person first when that file goes beyond their request. A file the task does not need stays out, even when the person asks for it: the session leaves it unchanged and names it in its summary.
- For a harness file, change it between tasks. While a task is open, writes under `.collet/` are refused, except `.collet/unverified.md`, and widening does not lift that. Close or drop the task, write the check, let `check` admit it, then open the next task.
- For an edit that a check caught, fix the edit.

## Alongside a planning tool

A planning tool that keeps `ROADMAP.jsonl` or `.foreman/` owns the plan. Collet owns the session boundary: the open task's files and the accept command. Collet never modifies `ROADMAP.jsonl` or `.foreman/`.

To tie a task directly to an entry of [Foreman](https://github.com/V-Songbird/foreman), the roadmap plugin from the same marketplace, run `bind`:

```shell
node "<plugin root>/scripts/collet.mjs" bind <foreman-id> [--scope "src/cart.mjs,test/**"] [--accept "npm test"] [--roadmap ROADMAP.jsonl] [--json]
```

`bind` reads `ROADMAP.jsonl` without editing it, pulls the entry's `title`, `why`, `planned_touches`, and verification command when present, and opens a Collet task linked to `<foreman-id>`. You can also pass `--foreman <id>` on `add`. The id has 1 to 64 letters, digits, `.`, `_` or `-`, and starts with a letter or digit, and `status` and `list` show it.

When that linked task closes with its checks and accept command passing, `close` prints the Foreman step that marks the entry `awaiting_acceptance`. It carries `<commit sha>` and `<Foreman plugin root>` for you to fill in after committing. Collet does not run it and does not change the roadmap files. A failing close, a dropped task, or a task opened without a Foreman link prints no step.

For a linked task, what nobody checked belongs in the entry's `unverified:` note lines. A passing close prints the `--unverified` text and then the `--left-out` text for you to add there, and writes neither to `.collet/unverified.md`. The scope check never refuses a write to `ROADMAP.jsonl` or `.foreman/`.

## Language checks

Built-in language bundles catch patterns that weaken the command that finishes a task, such as skipped tests, empty test bodies, blanket suppressions and commands that hide test failures. They read source text directly from the installed plugin and need no toolchain or repository mount.

| Language | Checks | Detected at the project root by any of |
| --- | --- | --- |
| JavaScript and TypeScript | 12, plus 1 opt-in | `package.json`, `tsconfig.json` or a lockfile (`package-lock.json`, `pnpm-lock.yaml`, `yarn.lock`, `bun.lock`) |
| Python | 8 | `pyproject.toml`, `requirements.txt`, `setup.cfg`, `tox.ini` or a lockfile (`uv.lock`, `poetry.lock`, `pdm.lock`) |
| Go | 5 | `go.mod`, `go.sum` or `go.work` |
| Rust | 7 | `Cargo.toml`, `Cargo.lock` or `rust-toolchain.toml` |
| JVM | 6 | `build.gradle.kts`, `build.gradle`, `settings.gradle.kts`, `settings.gradle`, `pom.xml` or `gradlew` |
| .NET | 9 | `*.csproj`, `*.sln`, `*.slnx`, `Directory.Build.props`, `Directory.Packages.props`, `global.json` or `nuget.config` |

Live hooks automatically apply every matching language bundle to edited files across Claude Code, Codex and Antigravity. To prove or run them manually from the CLI:

```shell
node "<plugin root>/scripts/collet.mjs" check --live --strict --json
```

To copy the detected language checks into a mounted project's `.collet/checks/` directory instead, pass `--checks` to `mount.mjs`:

```shell
node scripts/mount.mjs "<project-directory>" --accept "npm test" --checks
```

It selects every language detected at the project root, proves each example pair before writing, then runs the pairs in the mounted project. A failed pair exits non-zero. Failures are recorded in `.collet/checks/discarded.json`, which keeps failed custom checks out of live enforcement until they pass admission. If no supported bundle is detected, mounting with `--checks` refuses before writing anything.

The optional mount takes these options:

| Option | Effect |
| --- | --- |
| `--accept "<command>"` | The command a task closes with |
| `--checks` | Add the language bundles detected at the project root |
| `--edition <id>` | Pick a language instead of automatic selection; repeat it for several. Needs `--checks`. Ids: `javascript-typescript`, `python`, `go`, `rust`, `jvm`, `dotnet` |
| `--with <edition>.<class>` | Add an opt-in check, such as `javascript-typescript.type-widened-to-any` |
| `--remove <edition>.<class>` | Delete that check and keep it out of every later mount. Needs `--checks` |
| `--restore <edition>.<class>` | Take a removed check back |
| `--exclude <glob>` | Path globs no bundle check reads |
| `--ask-first "<item>"` | Something the person is asked about before it happens |
| `--ask-rule "<rule>"` | A Claude Code permission ask rule to add to `.claude/settings.json`; needs an `ask_first` list |

A fresh mount without `--checks` adds only the scope check. A later mount preserves each installed check and its examples, including your edits; new catalogue patterns do not upgrade those preserved files. A check missing its module or either kind of example stops the mount before writes.
