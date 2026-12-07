// Where the open task comes from. One definition, read by the task CLI, the check runner and the
// session hooks, so none of them can disagree about what is open.
//
// There is exactly one ledger: .collet/ledger.jsonl, written only by .collet/task.mjs. A planning
// tool's roadmap beside it owns the plan and is never read here; only this ledger decides what is
// open.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

export const COLLET = '.collet';

const OPEN_STATUS = 'in_progress';

function lines(path) {
  if (!existsSync(path)) return [];
  let text = '';
  try {
    text = readFileSync(path, 'utf8');
  } catch {
    return [];
  }
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      try {
        return JSON.parse(line);
      } catch {
        return null;
      }
    })
    .filter(Boolean);
}

export function colletLedger(root) {
  return lines(join(root, COLLET, 'ledger.jsonl'));
}

export function config(root) {
  const path = join(root, COLLET, 'config.json');
  if (!existsSync(path)) return null;
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return null;
  }
}

/** A config value that is still the template's placeholder says nothing and is treated as unset. */
export function filled(value) {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  if (!text || text.startsWith('REPLACE ME') || text.startsWith('REPLACE')) return null;
  return text;
}

// Characters a model reads and a person does not see: zero-width characters, the word joiner, a
// byte order mark, bidi embeddings and isolates, variation selectors and Unicode tags. Text holding
// them can carry an order nobody reviewing the file can read. The joiner inside an emoji and the
// tags of a subdivision flag render, so they are not matched. A subdivision flag is U+1F3F4, then
// two lowercase letter tags or three digit tags, one to four lowercase letter or digit tags, and
// the cancel tag U+E007F; any other tag is matched, including tags behind U+1F3F4 in another shape.
// U+FE0E or U+FE0F right after an Extended_Pictographic character, and U+FE0F between 0-9, # or *
// and the keycap U+20E3, choose how an emoji shows, so they are not matched; every other variation
// selector, U+FE00-U+FE0F and U+E0100-U+E01EF, is matched. The Mongolian free variation
// selectors U+180B-U+180D and U+180F right after a Mongolian letter or one of its combining marks
// U+1885, U+1886 or U+18A9, all in U+1820-U+1878 or U+1880-U+18AA, shape that letter, so they
// are not matched. Neither is the vowel separator U+180E, a format character, in the same place
// or right after such a selector. Anywhere else they are. Copied from anneal's audit, since collet ships alone; change both together.
// This is the one copy the task CLI, the mount and session start all read.
export const HIDDEN_CHARACTERS =
  /(?<!\p{Extended_Pictographic}\uFE0F?|[\u{1F3FB}-\u{1F3FF}])\u200D|(?<!\p{Extended_Pictographic}|[#*0-9](?=\uFE0F\u20E3))[\uFE0E\uFE0F]|(?<![\u1820-\u1878\u1880-\u18AA])[\u180B-\u180D\u180F]|(?<![\u1820-\u1878\u1880-\u18AA][\u180B-\u180D\u180F]?)\u180E|[\u200B\u200C\u2060\uFEFF\u202A-\u202E\u2066-\u2069\uFE00-\uFE0D\u{E0100}-\u{E01EF}]|(?<!\u{1F3F4}(?=(?:[\u{E0061}-\u{E007A}]{2}|[\u{E0030}-\u{E0039}]{3})[\u{E0030}-\u{E0039}\u{E0061}-\u{E007A}]{1,4}\u{E007F})[\u{E0030}-\u{E0039}\u{E0061}-\u{E007A}]*)[\u{E0000}-\u{E007F}]/gu;

/** The code points of `text` that do not show on screen. */
export const hiddenIn = (text) => [...String(text).matchAll(HIDDEN_CHARACTERS)].map(([char]) => char.codePointAt(0));

/** Those code points as U+XXXX, each named once. Tags are counted, never decoded. */
export function nameHidden(found) {
  const isTag = (code) => code >= 0xe0000 && code <= 0xe007f;
  const tags = found.filter(isTag).length;
  const named = [...new Set(found.filter((code) => !isTag(code)))].map(
    (code) => `U+${code.toString(16).toUpperCase().padStart(4, '0')}`
  );
  if (tags) named.push(`${tags} Unicode tag character${tags === 1 ? '' : 's'}`);
  return named.join(', ');
}

/**
 * Why `text` cannot be written as `field`, or null. What the ledger and the config hold is read
 * back into every session, so a character nobody sees is refused where the text is written.
 */
export function unseen(field, text) {
  const found = hiddenIn(text);
  return found.length ? `${field} holds characters that do not show on screen: ${nameHidden(found)}.` : null;
}

/** The open task, or null. `{ id, title, foreman, why, status, scope, accept, widenings }` */
export function openTask(root) {
  const entry = colletLedger(root)
    .filter((item) => item.status === OPEN_STATUS)
    .pop();
  if (!entry) return null;
  return {
    id: entry.id,
    title: entry.title ?? '',
    foreman: entry.foreman ?? null,
    why: entry.why ?? '',
    status: entry.status,
    scope: entry.scope ?? [],
    accept: entry.accept ?? null,
    widenings: entry.widenings ?? [],
  };
}

/** Check ids recorded in `.collet/checks/discarded.json` that failed admission and must not enforce. */
export function discardedCheckIds(root) {
  const path = join(root, COLLET, 'checks', 'discarded.json');
  if (!existsSync(path)) return new Set();
  try {
    const parsed = JSON.parse(readFileSync(path, 'utf8'));
    if (!Array.isArray(parsed?.discarded)) return new Set();
    const out = new Set();
    for (const item of parsed.discarded) {
      if (typeof item?.id === 'string' && item.id.trim()) {
        out.add(item.id.trim());
        out.add(`${item.id.trim()}.mjs`);
      }
    }
    return out;
  } catch {
    return new Set();
  }
}

/** Split an `accept` string on top-level `&&` outside quotes into ordered verification steps. */
export function splitAcceptSteps(accept) {
  const raw = typeof accept === 'string' ? accept.trim() : '';
  if (!raw) return [];
  const steps = [];
  let start = 0;
  let quote = null;
  for (let i = 0; i < raw.length; i += 1) {
    const c = raw[i];
    if (quote) {
      if (c === '\\' && quote !== "'") {
        i += 1;
        continue;
      }
      if (c === quote) quote = null;
      continue;
    }
    if (c === '"' || c === "'" || c === '`') {
      quote = c;
      continue;
    }
    if (c === '&' && raw[i + 1] === '&') {
      const part = raw.slice(start, i).trim();
      if (part) steps.push(part);
      start = i + 2;
      i += 1;
    }
  }
  const tail = raw.slice(start).trim();
  if (tail) steps.push(tail);
  return steps.length ? steps : [raw];
}

const RULES_SURFACES = new Set(['AGENTS.md', 'CLAUDE.md', '.cursor/rules/collet.md']);
const BLOCK_BEGIN_PREFIX = '<!-- collet:begin';
const BLOCK_END_TAG = '<!-- collet:end -->';

function stripRulesBlock(text) {
  const begin = text.indexOf(BLOCK_BEGIN_PREFIX);
  if (begin === -1) return null;
  const openEnd = text.indexOf('-->', begin);
  if (openEnd === -1) return null;
  const end = text.indexOf(BLOCK_END_TAG, openEnd + 3);
  if (end === -1) return null;
  return `${text.slice(0, begin)}${text.slice(end + BLOCK_END_TAG.length)}`;
}

/**
 * Deterministic working-tree digest (`HEAD` + changed/untracked non-harness files).
 * Any edit via editor, tool, or shell changes `digest` and marks earlier step runs `stale`.
 */
export function treeState(root) {
  const git = (args) =>
    execFileSync('git', args, {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      windowsHide: true,
      maxBuffer: 16 * 1024 * 1024,
    });
  try {
    const head = git(['rev-parse', 'HEAD']).trim();
    const changed = git(['diff', '--name-only', '--no-renames', '--relative', '-z', 'HEAD', '--', '.'])
      .split('\0')
      .filter(Boolean);
    const fresh = git(['ls-files', '--others', '--exclude-standard', '-z', '--', '.'])
      .split('\0')
      .filter(Boolean);
    const isExempt = (rel) => {
      const norm = rel.replace(/\\/g, '/');
      if (norm === COLLET || norm.startsWith(`${COLLET}/`)) return true;
      if (norm === 'ROADMAP.jsonl' || norm === '.foreman' || norm.startsWith('.foreman/')) return true;
      if (RULES_SURFACES.has(norm)) {
        try {
          const now = stripRulesBlock(readFileSync(join(root, norm), 'utf8'));
          if (now !== null) {
            let base = '';
            try {
              base = git(['show', `HEAD:./${norm}`]);
            } catch {
              base = '';
            }
            const clean = (s) => s.replace(/\r\n/g, '\n').trimEnd();
            if (clean(now) === clean(stripRulesBlock(base) ?? base)) return true;
          }
        } catch {
          /* count as changed */
        }
      }
      return false;
    };
    const changedFiles = [...new Set([...changed, ...fresh])].filter((rel) => !isExempt(rel)).sort();
    const hash = createHash('sha256');
    hash.update(`HEAD:${head}\n`);
    for (const rel of changedFiles) {
      const full = resolve(root, rel);
      try {
        if (existsSync(full) && lstatSync(full).isFile()) {
          const contentHash = createHash('sha256').update(readFileSync(full)).digest('hex');
          hash.update(`F:${rel}:${contentHash}\n`);
        } else {
          hash.update(`D:${rel}\n`);
        }
      } catch {
        hash.update(`U:${rel}\n`);
      }
    }
    return {
      available: true,
      head,
      digest: hash.digest('hex').slice(0, 16),
      changedFiles,
    };
  } catch {
    return { available: false, head: null, digest: null, changedFiles: [] };
  }
}

const PROOF_FILE = 'proof.json';

export function readTaskProof(root, taskId) {
  const path = join(root, COLLET, PROOF_FILE);
  if (!existsSync(path)) return null;
  try {
    const parsed = JSON.parse(readFileSync(path, 'utf8'));
    if (!parsed || typeof parsed !== 'object' || (taskId && parsed.task !== taskId)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function writeTaskProof(root, taskId, updater) {
  const dir = join(root, COLLET);
  const path = join(dir, PROOF_FILE);
  try {
    mkdirSync(dir, { recursive: true });
    if (existsSync(path) && lstatSync(path).isSymbolicLink()) return null;
    const current = readTaskProof(root, taskId) ?? {
      task: taskId,
      steps: {},
      partial_runs: [],
      close_failures: [],
      last_stop_digest: null,
    };
    const next = typeof updater === 'function' ? updater(current) : { ...current, ...updater, task: taskId };
    const stage = `${path}.${process.pid}.${Date.now()}.tmp`;
    writeFileSync(stage, `${JSON.stringify(next, null, 2)}\n`, 'utf8');
    renameSync(stage, path);
    return next;
  } catch {
    return null;
  }
}

export function clearTaskProof(root) {
  try {
    rmSync(join(root, COLLET, PROOF_FILE), { force: true });
  } catch {
    /* ignore */
  }
}

const normCmd = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

/** Record an observed shell command execution against the open task's verification steps. */
export function recordCommandRun(root, task, rawCommand, ok) {
  if (!task?.id || !task?.accept) return null;
  const cmd = normCmd(rawCommand);
  if (!cmd) return null;
  const steps = splitAcceptSteps(task.accept);
  const fullAccept = normCmd(task.accept);
  const cmdParts = splitAcceptSteps(cmd).map(normCmd);
  const matchedSteps =
    cmd === fullAccept
      ? steps
      : steps.filter((step) => {
          const ns = normCmd(step);
          return cmd === ns || cmdParts.includes(ns);
        });
  const narrowed = !matchedSteps.length
    ? steps.find((step) => {
        const ns = normCmd(step);
        return cmd.startsWith(`${ns} `) || cmd.startsWith(`${ns}\t`);
      })
    : null;
  if (!matchedSteps.length && !narrowed) return null;

  const state = treeState(root);
  const at = new Date().toISOString();
  return writeTaskProof(root, task.id, (prev) => {
    const nextSteps = { ...(prev.steps ?? {}) };
    for (const step of matchedSteps) {
      nextSteps[step] = {
        status: ok ? 'verified' : 'failed',
        tree_digest: state.digest,
        at,
      };
    }
    const partial = [...(prev.partial_runs ?? [])];
    if (narrowed) {
      partial.push({ command: cmd.slice(0, 200), step: narrowed, ok: Boolean(ok), at });
    }
    return {
      ...prev,
      task: task.id,
      steps: nextSteps,
      partial_runs: partial.slice(-10),
    };
  });
}

export function recordCloseFailure(root, taskId, code, message) {
  if (!taskId) return null;
  const at = new Date().toISOString();
  return writeTaskProof(root, taskId, (prev) => ({
    ...prev,
    task: taskId,
    close_failures: [...(prev.close_failures ?? []), { code, message: String(message ?? '').slice(0, 240), at }].slice(-10),
  }));
}

export function recordStopBlock(root, taskId, digest) {
  if (!taskId) return null;
  return writeTaskProof(root, taskId, (prev) => ({
    ...prev,
    task: taskId,
    last_stop_digest: digest ?? 'dirty',
    last_stop_at: new Date().toISOString(),
  }));
}

/** Evaluate each accept step of `task` against the current working-tree `digest`. */
export function evaluateSteps(root, task, state = treeState(root)) {
  const proof = task?.id ? readTaskProof(root, task.id) : null;
  const rawSteps = splitAcceptSteps(task?.accept);
  const recorded = proof?.steps ?? {};
  const steps = rawSteps.map((cmd) => {
    const rec = recorded[cmd];
    if (!rec) return { command: cmd, status: 'pending', at: null };
    if (rec.status === 'failed') return { command: cmd, status: 'failed', at: rec.at ?? null };
    if (rec.status === 'verified') {
      const fresh = state.digest !== null && rec.tree_digest === state.digest;
      return { command: cmd, status: fresh ? 'verified' : 'stale', at: rec.at ?? null };
    }
    return { command: cmd, status: 'pending', at: null };
  });
  return {
    state,
    proof,
    steps,
    partial_runs: proof?.partial_runs ?? [],
    close_failures: proof?.close_failures ?? [],
  };
}

/** Pair guard refusals for `taskId` with their `start` call target when `finish` lacked `call`. */
export function taskRefusals(guardEntries, taskId) {
  const starts = new Map();
  for (const entry of guardEntries) {
    if (entry?.start && (!taskId || entry.task === taskId)) {
      starts.set(entry.start, entry);
    }
  }
  const out = [];
  for (const entry of guardEntries) {
    if (!entry?.reason) continue;
    if (taskId && entry.task !== taskId) continue;
    const start = entry.finish ? starts.get(entry.finish) : null;
    out.push({
      at: entry.at ?? start?.at ?? null,
      check: entry.check ?? 'guard',
      tool: entry.tool ?? start?.tool ?? null,
      call: entry.call ?? start?.call ?? null,
      reason: entry.reason,
    });
  }
  return out;
}

export function buildCloseReceipt(root, task, guardEntries = []) {
  const state = treeState(root);
  const proof = task?.id ? readTaskProof(root, task.id) : null;
  const acceptSteps = splitAcceptSteps(task?.accept);
  const blocked = taskRefusals(guardEntries, task?.id);
  return {
    verified_at: new Date().toISOString(),
    tree_digest: state.digest,
    head: state.head,
    changed_files: state.changedFiles,
    widenings: (task?.widenings ?? []).length,
    steps: [
      { id: 'scope', label: 'scope', status: 'verified' },
      { id: 'checks', label: 'checks', status: 'verified' },
      ...acceptSteps.map((cmd) => ({ id: cmd, label: cmd, status: 'verified' })),
    ],
    blocked_shortcuts: blocked,
    partial_runs: proof?.partial_runs ?? [],
    close_failures: proof?.close_failures ?? [],
  };
}

export function formatReceiptLines(receipt) {
  if (!receipt) return [];
  const lines = [];
  const treeLabel = receipt.tree_digest ? `tree ${receipt.tree_digest}` : 'tree unrecorded';
  lines.push(
    `  proof: ${treeLabel} · ${receipt.changed_files?.length ?? 0} changed file(s) · widened ${receipt.widenings ?? 0}x`
  );
  const stepsText = (receipt.steps ?? []).map((s) => `[x] ${s.label}`).join(' · ');
  if (stepsText) lines.push(`  steps: ${stepsText}`);
  const blocked = receipt.blocked_shortcuts ?? [];
  if (blocked.length) {
    lines.push(`  blocked shortcuts (${blocked.length}):`);
    for (const item of blocked.slice(-5)) {
      const where = item.call ? ` on ${item.call}` : '';
      lines.push(`    - ${item.check}${where}: ${item.reason}`);
    }
  } else {
    lines.push('  blocked shortcuts: 0');
  }
  if (receipt.close_failures?.length) {
    lines.push(`  prior failed closes: ${receipt.close_failures.length}`);
  }
  return lines;
}
