#!/usr/bin/env node
// PreToolUse: refuse a call that scope or anti-shortcut checks fire on.
//
// Collet 1.0 Zero-Mount runs directly from the plugin with zero files copied into the repo:
//   - Always-on live anti-shortcut language checks run from `catalogue/*.json` across Claude Code
//     (Write/Edit/MultiEdit), Codex (`apply_patch`), and Antigravity (`write_file`/`edit_file` and
//     legacy equivalents), whether or not a task is open (unless `.collet/off` disables hooks).
//   - When a task is open in `.collet/ledger.jsonl`, scope enforcement refuses out-of-scope writes
//     by default (`refuse_out_of_scope_writes` defaults to `true`; set `false` in `.collet/config.json`
//     to warn instead), and `.collet/` harness paths are always refused.
//   - Custom project checks in `.collet/checks/*.mjs` still run first when present.
//
// The host is the first argument: `claude` (also Codex, which speaks the same shape) or
// `antigravity`. It decides how the call is read off the event and how the answer is written.
import { appendFileSync, closeSync, existsSync, fstatSync, openSync, readdirSync, readSync } from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';

import { zeroMountSpecs } from '../scripts/catalogue.mjs';
import { checkDeletedTests, checkSource, parseApplyPatch } from '../templates/source.mjs';
import { discardedCheckIds } from '../templates/state.mjs';
import { COLLET, config, disabled, host, mounted, PLUGIN_ROOT, projectModule, readEvent, root } from './lib.js';

const SCOPE = 'scope.mjs';
// In Collet 1.0, out-of-scope writes on an open task are refused by default. A project can opt
// out to warn-only by setting `refuse_out_of_scope_writes: false` in `.collet/config.json`.
const REFUSE_OUTSIDE = 'refuse_out_of_scope_writes';
const SOURCE_TOOLS = new Set(['Write', 'Edit', 'MultiEdit', 'apply_patch']);
const LOG = 'guard-log.jsonl';
// hooks.json gives the guard 10 s, and a host that cuts it short lets the call go ahead unjudged.
// A start older than that with no finish is such a call, not one still running beside this one.
const TIMEOUT_MS = 10_000;
const TAIL_BYTES = 64 * 1024;
// One id per guard call, so that its finish can be matched to its start.
const RUN = `${Date.now()}-${process.pid}`;

// Custom checks the project owns (excluding run.mjs and scope.mjs), in stable order.
function customCheckFiles(dir) {
  try {
    return readdirSync(join(dir, COLLET, 'checks'))
      .filter((name) => name.endsWith('.mjs') && name !== 'run.mjs' && name !== SCOPE)
      .sort();
  } catch {
    return [];
  }
}

function relativeTarget(dir, target, cwd) {
  if (typeof target !== 'string' || !target) return null;
  const base = resolve(dir);
  const abs = resolve(base, cwd ?? base, target);
  const rel = relative(base, abs).split('\\').join('/');
  if (!rel || isAbsolute(rel) || rel === '..' || rel.startsWith('../')) return null;
  return rel;
}

function callFiles(dir, call) {
  const input = call?.input ?? {};
  const cwd = call?.cwd ?? dir;
  if (call?.tool === 'apply_patch') {
    const ops = parseApplyPatch(input.patch ?? input.input ?? input.command ?? input.content);
    if (!ops) return [];
    return [...new Set(ops.flatMap((op) => [op.path, op.to]).map((p) => relativeTarget(dir, p, cwd)).filter(Boolean))];
  }
  const rel = relativeTarget(dir, input.file_path, cwd);
  return rel ? [rel] : [];
}

/**
 * What the checks say about this call: `refused`, the refusal or null, and `outside`, a write
 * outside the open task that a project with `refuse_out_of_scope_writes: false` lets through.
 * The harness's own files and every other check refuse whatever the config says.
 */
async function judged(dir, task, call) {
  const settings = config(dir);
  const strict = settings[REFUSE_OUTSIDE] !== false;
  let outside = null;
  const seenIds = new Set();
  const files = callFiles(dir, call);
  const harnessOnly = files.length > 0 && files.every((rel) => rel === COLLET || rel.startsWith(`${COLLET}/`));

  if (task) {
    // 1. Scope check (project copy if mounted, else plugin fallback).
    const scopeMod = await projectModule(dir, join('checks', SCOPE));
    if (typeof scopeMod?.check === 'function') {
      let result;
      try {
        result = scopeMod.check({ root: dir, task, call });
      } catch {
        result = null;
      }
      if (result?.fires) {
        const found = { file: SCOPE, id: scopeMod.id ?? 'scope', reason: result.reason, harness: result.harness === true };
        if (!found.harness && !strict) {
          outside = found;
        } else {
          return { refused: found, outside: null };
        }
      }
    }
  }

  // 2. Project custom checks in `.collet/checks/*.mjs` (always-on unless authoring .collet/ between tasks, excluding discarded.json).
  if (!(!task && harnessOnly)) {
    const discarded = discardedCheckIds(dir);
    for (const file of customCheckFiles(dir)) {
      if (discarded.has(file)) continue;
      const check = await projectModule(dir, join('checks', file));
      if (typeof check?.check !== 'function') continue;
      const id = check.id ?? file.replace(/\.mjs$/, '');
      if (discarded.has(id)) continue;
      let result;
      try {
        result = check.check({ root: dir, task, call });
      } catch {
        continue; // a check that throws must not stop the session, nor the checks after it
      }
      if (!result?.skipped) seenIds.add(id);
      if (result?.fires) {
        return { refused: { file, id, reason: result.reason, harness: result.harness === true }, outside: null };
      }
    }
  }

  // 3. Always-on Zero-Mount plugin anti-shortcut checks across all 3 hosts.
  if (SOURCE_TOOLS.has(call.tool) && !(!task && harnessOnly)) {
    if (files.length) {
      const editions = Array.isArray(settings.editions) ? settings.editions.filter((id) => typeof id === 'string') : [];
      const enabled = Array.isArray(settings.enabled_checks) ? settings.enabled_checks.filter((id) => typeof id === 'string') : [];
      const removed = Array.isArray(settings.removed_checks) ? settings.removed_checks.filter((id) => typeof id === 'string') : [];
      let specs = [];
      try {
        specs = zeroMountSpecs(dir, { editions, enabled, removed, files });
      } catch {
        specs = [];
      }
      for (const spec of specs) {
        if (seenIds.has(spec.id)) continue;
        let result;
        try {
          result = checkSource({ root: dir, task, call, alwaysOn: true, detailed: true }, spec);
        } catch {
          continue;
        }
        if (result?.fires) {
          return {
            refused: { file: `${spec.id}.mjs`, id: spec.id, reason: result.reason, harness: false },
            outside: null,
          };
        }
      }
      if (!seenIds.has('deleted-test') && !removed.includes('deleted-test')) {
        let deleted = null;
        try {
          deleted = checkDeletedTests({ root: dir, call, detailed: true });
        } catch {
          deleted = null;
        }
        if (deleted?.fires) {
          return {
            refused: { file: 'deleted-test.mjs', id: 'deleted-test', reason: deleted.reason, harness: false },
            outside: null,
          };
        }
      }
    }
  }

  return { refused: null, outside };
}

function cliCommand(dir) {
  return existsSync(join(dir, COLLET, 'task.mjs'))
    ? 'node .collet/task.mjs'
    : `node "${join(PLUGIN_ROOT, 'scripts', 'collet.mjs')}"`;
}

// Scope marks a refusal of the harness's own files with `harness: true`; the wording is for people.
function remedy(dir, { file, harness }) {
  const cli = cliCommand(dir);
  if (file === SCOPE && harness) {
    return (
      ` Widening cannot make a harness file writable. Change the harness between tasks: finish and ` +
      `close the open task with ${cli} close --left-out "..." --unverified "...", add ` +
      `the check or make the change with no task open, then open the next task. Until then, name ` +
      `what the harness needs in your summary.`
    );
  }
  if (file === SCOPE) {
    return (
      ` Widen the task only for a file the stated task needs: ` +
      `${cli} widen --add <path> --why "<reason>". A file the task does not need ` +
      `stays out, even when the person asks for it. If a needed file goes beyond what the person ` +
      `asked for, ask them first. ` +
      `When the file is not needed, or nobody can be asked, leave it alone and name it in your summary.`
    );
  }
  return (
    ` Fix the edit rather than working around the check. If this is a false alarm, leave the check ` +
    `alone and say so in your summary.`
  );
}

/** Append one record to the guard log. The log never decides: a record it cannot write is skipped. */
function record(dir, entry) {
  try {
    appendFileSync(join(dir, COLLET, LOG), `${JSON.stringify({ at: new Date().toISOString(), ...entry })}\n`);
  } catch {
    /* the answer matters more than the record of it */
  }
}

/** Earlier guard calls of this task that started, never finished and were not reported yet. */
function cutShort(dir, taskId) {
  // The log gains two lines for every call the guard judges, so only its tail is read: a call cut
  // short is reported by one of the calls just after it.
  const tail = Buffer.alloc(TAIL_BYTES);
  let read = 0;
  try {
    const fd = openSync(join(dir, COLLET, LOG), 'r');
    try {
      read = readSync(fd, tail, 0, TAIL_BYTES, Math.max(0, fstatSync(fd).size - TAIL_BYTES));
    } finally {
      closeSync(fd);
    }
  } catch {
    return [];
  }
  const entries = tail.toString('utf8', 0, read).split('\n').flatMap((line) => {
    try {
      return [JSON.parse(line)];
    } catch {
      return [];
    }
  });
  const closed = new Set(entries.flatMap((entry) => [entry.finish, entry.reported]));
  return entries.filter(
    (entry) => entry.start && entry.task === taskId && !closed.has(entry.start) && Date.now() - Date.parse(entry.at) > TIMEOUT_MS
  );
}

/** The call in one line for the log: its command, or the file it writes. */
function described(call) {
  const input = call.input ?? {};
  return String(input.command ?? input.file_path ?? input.notebook_path ?? input.patch ?? '').replace(/\s+/g, ' ').slice(0, 200);
}

const event = readEvent();
const adapter = host(process.argv[2]);
const dir = root(event);
const call = adapter.call(event);

let refused = null;
let outside = null;
let earlier = [];

if (!disabled(dir)) {
  const task = mounted(dir) ? (await projectModule(dir, 'state.mjs'))?.openTask(dir) : null;
  earlier = task ? cutShort(dir, task.id) : [];
  if (task) {
    // Written before any check runs: a guard cut short from here on leaves a start with no finish.
    const target = described(call);
    record(dir, { start: RUN, task: task.id, tool: call.tool, call: target });
    ({ refused, outside } = await judged(dir, task, call));
    record(dir, { finish: RUN, ...(refused && { task: task.id, check: refused.id, tool: call.tool, reason: refused.reason, call: target }) });
  } else {
    ({ refused, outside } = await judged(dir, null, call));
    if (refused && existsSync(join(dir, COLLET))) {
      record(dir, { finish: RUN, check: refused.id, tool: call.tool, reason: refused.reason, call: described(call) });
    }
  }
}

const cli = cliCommand(dir);
const notice = [
  ...(outside
    ? [`${outside.reason} The write goes ahead; ${cli} close counts it against the task unless the task is widened for a file it needs or the change is undone.`]
    : []),
  ...earlier.map((entry) => `A guard call did not finish: ${entry.tool} ${entry.call} at ${entry.at}. The host may have run it unjudged; check what it changed.`),
].join(' ');
const answer = refused ? adapter.deny(`${refused.reason}${remedy(dir, refused)}${notice && ` ${notice}`}`) : adapter.allow(notice);
if (answer) process.stdout.write(JSON.stringify(answer));
for (const entry of earlier) record(dir, { reported: entry.start });
