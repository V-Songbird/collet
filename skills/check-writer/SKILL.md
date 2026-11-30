---
name: check-writer
description: >-
  Writes a new check for a project that uses collet — the mistake it catches,
  the check itself, and the two fixtures that prove it. Use when asked to
  guard a mistake that keeps happening, to add a check or guardrail, to stop
  an agent repeating a specific error, or when a mistake in this repository
  has a shape that could be caught by a machine. ONLY when the project already
  has a `.collet/` directory. Not for mounting the harness, which task-harness
  does.
compatibility: Requires Node 22 or later and a project with collet already mounted.
---

# Check writer

A check is admitted on one basis only: **it fires on its own violation fixture and stays silent on its own near miss.**

On Antigravity, always pass the user-named project root as `Cwd` on `run_command` (ask first if none was named).

## 1. Check for an open task first

Run `node .collet/task.mjs status` before writing anything. While a task is open, the session guard refuses writes under `.collet/` (except `.collet/unverified.md`), and `task.mjs widen` refuses `.collet` paths too. Do not bypass the refusal via shell writes or `.collet/off`:
1. If a task is open, tell the person and finish/close it first (`node .collet/task.mjs close --left-out "..." --unverified "..."`; if its accept command cannot pass yet, note the pending check in `--left-out` or your summary).
2. With no task open, write and admit the check below, then open the next task.

## 2. Name the mistake, then write the check and fixtures in one parallel batch

State the concrete slip in one sentence (e.g., *"An error caught and dropped on the floor"*; ask or inspect history if none is named yet). Then write `.collet/checks/<name>.mjs` and its fixtures together in a single parallel tool turn:

```js
export const id = 'no-dropped-errors';
export const what = 'an error caught and dropped on the floor';

export function check({ root, task, call }) {   // editor call-time check (sync)
  return { fires: false, reason: '' };
}

export function live({ root, task }) {          // working-tree check required at task close (sync)
  return { fires: false, reason: '' };          // return { fires: false, skipped: true, reason } when unable to look
}
```

- Pure synchronous Node stdlib only: no network, no writes, no async/Promises, never throw on malformed input (`fires: false` with `reason`).
- **Never return a quiet pass from `live` when a baseline or tool is unavailable** — return `skipped: true` (`task.mjs close` runs `--live --strict`, which treats `skipped: true` or a missing `live` export as a close blocker; explain that before installing any call-only check, and never stub an always-passing `live`).
- Pair `.collet/checks/<name>.mjs` with `<name>.violation.json` (must fire) and `<name>.nearmiss.json` (realistic look-alike edit that must NOT fire; extra suffixed pairs like `<name>.violation-shell.json` are welcome). Each fixture has `{ "what": "...", "setup": { "path": "contents" }, "task": {...}, "call": {...} }`.

## 3. Run admission and state honest limits

```bash
node .collet/checks/run.mjs
```

Failed checks or invalid fixtures land in `.collet/checks/discarded.json` and are never counted as active coverage. Fix and re-run until admitted (announcing explicitly if a near-miss fixture was actually a real violation), then state in three short lines: what inputs the check inspects vs misses, whether it blocks or records, and that fixtures prove only the planted cases until seen in live work.
