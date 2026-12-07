#!/usr/bin/env node
// Stop / TaskCompleted / SubagentStop gate across Claude Code, Codex and Antigravity.
// Blocks premature turn completion only when an open task has unclosed working-tree changes
// (or a failed close attempt) on a tree digest not already gated once, staying silent on
// projects without an open task and on read-only question turns.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { evaluateSteps, openTask, recordStopBlock, taskRefusals } from '../templates/state.mjs';
import { COLLET, disabled, mounted, PLUGIN_ROOT, readEvent, root, withoutHidden } from './lib.js';

const event = readEvent();
const isAntigravity = process.argv[2] === 'antigravity';

function allow() {
  if (isAntigravity) process.stdout.write('{}');
}

function cliCommand(dir) {
  return existsSync(join(dir, COLLET, 'task.mjs'))
    ? 'node .collet/task.mjs'
    : `node "${join(PLUGIN_ROOT, 'scripts', 'collet.mjs')}"`;
}

function readGuardLog(dir) {
  try {
    return readFileSync(join(dir, COLLET, 'guard-log.jsonl'), 'utf8')
      .split('\n')
      .flatMap((line) => {
        try {
          return line.trim() ? [JSON.parse(line)] : [];
        } catch {
          return [];
        }
      });
  } catch {
    return [];
  }
}

const dir = root(event);
if (disabled(dir) || !mounted(dir)) {
  allow();
  process.exit(0);
}

const task = openTask(dir);
if (!task) {
  allow();
  process.exit(0);
}

const hookEvent = event.hook_event_name ?? event.hookEventName ?? 'Stop';
const isTaskCompleted = hookEvent === 'TaskCompleted';

if (isAntigravity) {
  if (event.continuationActive === true) {
    allow();
    process.exit(0);
  }
  if (event.terminationReason && event.terminationReason !== 'NO_TOOL_CALL') {
    allow();
    process.exit(0);
  }
} else if (!isTaskCompleted && event.stop_hook_active === true) {
  allow();
  process.exit(0);
}

const evaluated = evaluateSteps(dir, task);
const hasChanges = evaluated.state.available ? evaluated.state.changedFiles.length > 0 : false;
const closeFailures = evaluated.close_failures.length;

if (!hasChanges && closeFailures === 0) {
  allow();
  process.exit(0);
}

const stamp = `${evaluated.state.digest ?? 'no-git'}:${closeFailures}`;
if (!isTaskCompleted && evaluated.proof?.last_stop_digest === stamp) {
  allow();
  process.exit(0);
}

if (!isTaskCompleted) {
  recordStopBlock(dir, task.id, stamp);
}

const visible = withoutHidden();
const id = visible('id', String(task.id));
const title = visible('title', String(task.title ?? ''));
const accept = visible('accept', String(task.accept ?? ''));
const cli = cliCommand(dir);
const stepSummary = evaluated.steps
  .map((s) => `${visible('step', s.command)}: ${s.status}`)
  .join(', ');
const blockedCount = taskRefusals(readGuardLog(dir), task.id).length;

const reason =
  `Task ${id} ("${title}") is still open with unclosed changes` +
  (stepSummary ? ` (${stepSummary})` : '') +
  (blockedCount ? ` and ${blockedCount} blocked shortcut attempt(s)` : '') +
  `. Run \`${cli} close --left-out "..." --unverified "..."\` so strict live checks and \`${accept}\` pass on the current working tree before finishing. ` +
  `If a real blocker or missing user input prevents closing, explain that blocker clearly and leave the task open without claiming completion.`;

if (isAntigravity) {
  process.stdout.write(JSON.stringify({ decision: 'continue', reason }));
} else {
  process.stdout.write(JSON.stringify({ decision: 'block', reason }));
}
