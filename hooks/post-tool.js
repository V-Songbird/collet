#!/usr/bin/env node
// PostToolUse across Claude Code, Codex and Antigravity (records verification command runs sealed
// to the current Git tree_digest), plus Antigravity PostInvocation (renders a 0-token inline
// user_markdown checklist when open-task verification state changed during the turn).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  colletLedger,
  evaluateSteps,
  openTask,
  recordCommandRun,
  taskRefusals,
} from '../templates/state.mjs';
import { COLLET, disabled, mounted, readEvent, root, withoutHidden } from './lib.js';

const event = readEvent();
const isAntigravity = process.argv[2] === 'antigravity';
const isPostInvocation =
  isAntigravity && (event.hookEventName === 'PostInvocation' || process.argv[3] === 'post-invocation');

function empty() {
  if (isAntigravity) process.stdout.write('{}');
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

function stampPath(eventObj, dir) {
  const base = process.env.PLUGIN_DATA || join(tmpdir(), 'collet-ui');
  try {
    mkdirSync(base, { recursive: true });
  } catch {
    /* fallback handled by write */
  }
  const key = String(eventObj.conversationId || dir || 'default').replace(/[^A-Za-z0-9_-]/g, '_');
  return join(base, `post-${key}.json`);
}

function readStamp(file) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

function writeStamp(file, data) {
  try {
    writeFileSync(file, `${JSON.stringify(data)}\n`, 'utf8');
  } catch {
    /* non-fatal */
  }
}

function renderOpenMarkdown(task, evaluated, blocked) {
  const visible = withoutHidden();
  const id = visible('id', String(task.id));
  const title = visible('title', String(task.title ?? ''));
  const icon = (s) => (s === 'verified' ? '`[x]`' : s === 'failed' ? '`[!]`' : s === 'stale' ? '`[~]`' : '`[ ]`');
  const steps = evaluated.steps.map((s) => `${icon(s.status)} \`${visible('step', s.command)}\``).join(' · ');
  const parts = [`**Collet · \`${id}\`** (${title})`, steps || '`[ ]` accept pending'];
  if (blocked.length) {
    const last = blocked.at(-1);
    const where = last.call ? ` on \`${visible('call', String(last.call).slice(0, 60))}\`` : '';
    parts.push(`${blocked.length} shortcut(s) blocked (latest: \`${visible('check', String(last.check))}\`${where})`);
  }
  if (evaluated.close_failures.length) {
    parts.push(`${evaluated.close_failures.length} failed close attempt(s)`);
  }
  return parts.join(' — ');
}

function renderClosedMarkdown(entry) {
  const visible = withoutHidden();
  const id = visible('id', String(entry.id));
  const title = visible('title', String(entry.title ?? ''));
  const proof = entry.proof ?? {};
  const steps = (proof.steps ?? []).map((s) => `\`[x]\` \`${visible('step', String(s.label))}\``).join(' · ');
  const blockedCount = proof.blocked_shortcuts?.length ?? 0;
  const tree = proof.tree_digest ? ` · tree \`${proof.tree_digest}\`` : '';
  return `**Collet · \`${id}\` closed** (${title})${tree} — ${steps} · \`${blockedCount}\` shortcut(s) blocked`;
}

const dir = root(event);
if (disabled(dir) || !mounted(dir)) {
  empty();
  process.exit(0);
}

if (isPostInvocation) {
  const task = openTask(dir);
  const file = stampPath(event, dir);
  const prev = readStamp(file);

  if (task) {
    const evaluated = evaluateSteps(dir, task);
    const blocked = taskRefusals(readGuardLog(dir), task.id);
    const activeWork =
      evaluated.state.changedFiles.length > 0 ||
      blocked.length > 0 ||
      evaluated.close_failures.length > 0 ||
      evaluated.steps.some((s) => s.status !== 'pending');
    const sig = JSON.stringify({
      id: task.id,
      digest: activeWork ? evaluated.state.digest : null,
      steps: evaluated.steps.map((s) => [s.command, s.status]),
      blocked: blocked.length,
      failures: evaluated.close_failures.length,
    });
    writeStamp(file, { activeTaskId: task.id, sig });
    if (!activeWork || prev?.sig === sig) {
      empty();
      process.exit(0);
    }
    const markdown = renderOpenMarkdown(task, evaluated, blocked);
    process.stdout.write(
      JSON.stringify({
        injectSteps: [{ systemMessage: { systemMessage: '', metadata: { user_markdown: markdown } } }],
      })
    );
    process.exit(0);
  }

  // No open task: emit once only if the task we were tracking in this conversation just closed.
  const last = colletLedger(dir).at(-1);
  if (prev?.activeTaskId && last && last.id === prev.activeTaskId && last.status === 'done') {
    writeStamp(file, { activeTaskId: null, closedTaskId: last.id });
    const markdown = renderClosedMarkdown(last);
    process.stdout.write(
      JSON.stringify({
        injectSteps: [{ systemMessage: { systemMessage: '', metadata: { user_markdown: markdown } } }],
      })
    );
    process.exit(0);
  }

  empty();
  process.exit(0);
}

// PostToolUse: record verification command executions against the open task's steps.
const task = openTask(dir);
if (!task) {
  empty();
  process.exit(0);
}

let command = '';
let ok = true;
if (isAntigravity) {
  if (event.toolCall?.name !== 'run_command') {
    empty();
    process.exit(0);
  }
  command = String(event.toolCall?.args?.CommandLine ?? '');
  ok = !event.error;
} else {
  const tool = event.tool_name ?? '';
  if (tool && !['Bash', 'PowerShell'].includes(tool)) {
    process.exit(0);
  }
  command = String(event.tool_input?.command ?? '');
  const resp = event.tool_response ?? event.tool_result;
  ok =
    event.is_error !== true &&
    !(typeof resp?.exit_code === 'number' && resp.exit_code !== 0) &&
    !(typeof resp?.exitCode === 'number' && resp.exitCode !== 0) &&
    resp?.interrupted !== true;
}

if (command && !/\b(?:collet\.mjs|\.collet[\\/]+task\.mjs)\b/.test(command) && existsSync(join(dir, COLLET))) {
  recordCommandRun(dir, task, command, ok);
}

empty();
