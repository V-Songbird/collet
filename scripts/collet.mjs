#!/usr/bin/env node
// Collet 1.0 Zero-Mount CLI — executed directly from the installed plugin with zero template
// files copied into the target repository.
//
//   collet add --title "..." --why "..." --scope "src/**,test/**" --accept "npm test" [--foreman <id>] [--json]
//   collet bind <foreman-id> [--scope "src/**"] [--accept "npm test"] [--roadmap ROADMAP.jsonl] [--json]
//   collet status [--json]
//   collet list [--json]
//   collet widen --add <path> --why "<reason>" [--json]
//   collet close --left-out "..." --unverified "..." [--json]
//   collet drop --why "<reason>" [--json]
//   collet check [--live] [--strict] [--edition <id>]... [--json]
//
// Every command accepts `--root <dir>` and `--json`. With `--json`, stdout is one JSON object
// carrying `{ ok, code, file, line, message, fix_hint }` (plus `findings` and command data) and
// deterministic exit codes: 0 ok, 1 check/accept failure, 2 usage/validation/precondition error.
import {
  appendFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';

import {
  buildCloseReceipt,
  clearTaskProof,
  COLLET,
  colletLedger,
  config as readConfig,
  discardedCheckIds,
  evaluateSteps,
  filled,
  formatReceiptLines,
  HIDDEN_CHARACTERS,
  openTask,
  recordCloseFailure,
  taskRefusals,
  unseen,
} from '../templates/state.mjs';
import { expandScope } from '../templates/task.mjs';
import * as builtinScope from '../templates/checks/scope.mjs';
import { checkSource, liveDeletedTests, liveSource } from '../templates/source.mjs';
import { allCatalogues, detectCatalogues, specsForCatalogue, zeroMountSpecs } from './catalogue.mjs';

const PLUGIN_ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const FOREMAN_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

function usageText() {
  return [
    'Usage: collet <command> [options]',
    '',
    'Commands:',
    '  add     --title <t> --why <w> --scope <paths> [--accept <cmd>] [--foreman <id>]',
    '  bind    <foreman-id> [--scope <paths>] [--accept <cmd>] [--roadmap <path>]',
    '  status  Show open task, scope, denials, and active Zero-Mount editions',
    '  list    List all tasks in .collet/ledger.jsonl',
    '  widen   --add <path> --why <reason>',
    '  close   --left-out <text> --unverified <text>',
    '  drop        --why <reason>',
    '  check       [--live] [--strict] [--edition <id>]...',
    '  statusline  Compact one-line status for CLI status bars (silent when idle)',
    '  help        Show this help',
    '',
    'Global flags:',
    '  --root <dir>   Target repository root (defaults to nearest .collet/ or .git, else cwd)',
    '  --json         Emit deterministic JSON { ok, code, file, line, message, fix_hint }',
  ].join('\n');
}

function resolveProjectRoot(explicitRoot, cwd = process.cwd()) {
  if (explicitRoot) return resolve(cwd, explicitRoot);
  if (process.env.COLLET_ROOT) return resolve(cwd, process.env.COLLET_ROOT);
  const start = resolve(cwd);
  for (let dir = start; ; dir = dirname(dir)) {
    if (existsSync(join(dir, COLLET, 'ledger.jsonl')) || existsSync(join(dir, COLLET, 'config.json'))) return dir;
    if (dirname(dir) === dir) break;
  }
  for (let dir = start; ; dir = dirname(dir)) {
    if (existsSync(join(dir, '.git'))) return dir;
    if (dirname(dir) === dir) return start;
  }
}

const VALUE_FLAGS = {
  '--add': 'add',
  '--scope': 'scope',
  '--why': 'why',
  '--left-out': 'leftOut',
  '--unverified': 'unverified',
  '--title': 'title',
  '--accept': 'accept',
  '--foreman': 'foreman',
  '--id': 'id',
  '--roadmap': 'roadmap',
  '--root': 'root',
  '--edition': 'edition',
};

const BOOL_FLAGS = new Set(['--json', '--live', '--strict', '--help', '-h']);

function parseFlags(argv) {
  const out = {
    add: [],
    scope: [],
    edition: [],
    positional: [],
    why: null,
    leftOut: null,
    unverified: null,
    title: null,
    accept: null,
    foreman: null,
    id: null,
    roadmap: null,
    root: null,
    json: false,
    live: false,
    strict: false,
    help: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (BOOL_FLAGS.has(token)) {
      if (token === '--json') out.json = true;
      else if (token === '--live') out.live = true;
      else if (token === '--strict') out.strict = true;
      else out.help = true;
      continue;
    }
    const key = VALUE_FLAGS[token];
    if (key) {
      const value = argv[i + 1];
      if (value === undefined || Object.hasOwn(VALUE_FLAGS, value) || BOOL_FLAGS.has(value)) {
        throw {
          code: 'MISSING_FLAG_VALUE',
          message: `${token} needs a value`,
          fix_hint: `Pass a value after ${token}. Run \`collet help\` for usage.`,
        };
      }
      if (Array.isArray(out[key])) out[key].push(value);
      else out[key] = value;
      i += 1;
      continue;
    }
    if (token.startsWith('-')) {
      throw {
        code: 'UNKNOWN_FLAG',
        message: `Unknown option: ${token}`,
        fix_hint: 'Run `collet help` to see supported options.',
      };
    }
    out.positional.push(token);
  }
  return out;
}

function listCsv(values) {
  return values
    .flatMap((value) => String(value ?? '').split(','))
    .map((value) => value.trim())
    .filter(Boolean);
}

function harnessEntries(paths) {
  return paths.filter((p) => {
    const entry = p.split('\\').join('/').replace(/^\.\//, '').replace(/\/+$/, '');
    return `${entry}/`.toLowerCase().startsWith(`${COLLET}/`) && entry !== `${COLLET}/unverified.md`;
  });
}

const pathField = (flag, p) => `${flag} ${JSON.stringify(p.replace(HIDDEN_CHARACTERS, ''))}`;

function checkUnseen(fields) {
  return fields.map(([field, value]) => unseen(field, value)).filter(Boolean);
}

function nextId(tasks) {
  const highest = tasks.reduce((best, item) => {
    const value = Number.parseInt(String(item.id ?? '').replace(/^t/, ''), 10);
    return Number.isFinite(value) && value > best ? value : best;
  }, 0);
  return `t${highest + 1}`;
}

function writeLedger(root, tasks) {
  const stateDir = join(root, COLLET);
  const ledgerPath = join(stateDir, 'ledger.jsonl');
  mkdirSync(stateDir, { recursive: true });
  if (existsSync(ledgerPath) && lstatSync(ledgerPath).isSymbolicLink()) {
    throw new Error('.collet/ledger.jsonl is a symbolic link; refusing to overwrite');
  }
  const stage = `${ledgerPath}.${process.pid}.${Date.now()}.stage`;
  writeFileSync(stage, tasks.map((item) => JSON.stringify(item)).join('\n') + '\n', 'utf8');
  renameSync(stage, ledgerPath);
}

function guardLog(root) {
  let lines = [];
  try {
    lines = readFileSync(join(root, COLLET, 'guard-log.jsonl'), 'utf8').split('\n');
  } catch {
    return [];
  }
  return lines.flatMap((line) => {
    try {
      return [JSON.parse(line)];
    } catch {
      return [];
    }
  });
}

function recentDenials(root, taskId = null, limit = 3) {
  return taskRefusals(guardLog(root), taskId).slice(-limit);
}

function unfinishedCalls(root, id, limit = 3) {
  const entries = guardLog(root);
  const finished = new Set(entries.map((entry) => entry.finish));
  return entries
    .filter((entry) => entry.start && entry.task === id && !finished.has(entry.start) && Date.now() - Date.parse(entry.at) > 10_000)
    .slice(-limit);
}

function pruneGuardLog(root, id) {
  const logPath = join(root, COLLET, 'guard-log.jsonl');
  const temp = `${logPath}.${process.pid}.tmp`;
  try {
    const read = readFileSync(logPath);
    const lines = read.toString('utf8').split('\n');
    const entries = lines.map((line) => {
      try {
        const entry = JSON.parse(line);
        return entry && typeof entry === 'object' ? entry : null;
      } catch {
        return null;
      }
    });
    const finished = new Set(entries.flatMap((entry) => (entry?.finish ? [entry.finish] : [])));
    const starts = new Set(entries.flatMap((entry) => (entry?.start && entry.task === id ? [entry.start] : [])));
    const done = new Set([...starts].filter((start) => finished.has(start)));
    const kept = lines.filter((line, index) => {
      const entry = entries[index];
      if (!entry) return true;
      if (entry.start && entry.task === id) return !done.has(entry.start);
      if (entry.finish && !entry.reason) return !done.has(entry.finish);
      if (entry.reported) return !starts.has(entry.reported);
      return true;
    });
    if (kept.length === lines.length) return;
    writeFileSync(temp, kept.join('\n'));
    const appended = readFileSync(logPath).subarray(read.length);
    if (appended.length) appendFileSync(temp, appended);
    renameSync(temp, logPath);
  } catch {
    rmSync(temp, { force: true });
  }
}

function describeTask(task) {
  return [
    `task ${task.id} — ${task.title} [${task.status}]`,
    task.foreman ? `  foreman: ${task.foreman}` : null,
    `  why:    ${task.why ?? ''}`,
    `  scope:  ${(task.scope ?? []).join(', ')}`,
    `  accept: ${task.accept ?? 'none recorded'}`,
    task.widenings?.length
      ? `  widened ${task.widenings.length}x: ${task.widenings.map((w) => `${w.path} (${w.why})`).join('; ')}`
      : '  widened 0x',
    task.status === 'done' ? `  left out: ${task.left_out}\n  not checked: ${task.unverified}` : null,
    task.status === 'dropped' ? `  dropped: ${task.dropped_why}` : null,
  ]
    .filter(Boolean)
    .join('\n');
}

function makeFinding({ ok = false, code, file = '.', line = 1, message, fix_hint = null }) {
  return {
    ok,
    code,
    file: String(file || '.').replace(/\\/g, '/'),
    line: Math.max(1, Number(line) || 1),
    message,
    fix_hint,
  };
}

function emitResult(jsonMode, exitCode, payload, humanLines = null) {
  if (jsonMode) {
    process.stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
  } else if (humanLines) {
    const text = Array.isArray(humanLines) ? humanLines.join('\n') : String(humanLines);
    if (exitCode === 0) process.stdout.write(`${text}\n`);
    else process.stderr.write(`${text}\n`);
  } else if (exitCode === 0) {
    process.stdout.write(`${payload.message}\n`);
  } else {
    process.stderr.write(`${payload.message}${payload.fix_hint ? `\n${payload.fix_hint}` : ''}\n`);
  }
  return exitCode;
}

function fail(jsonMode, exitCode, { code, file = '.', line = 1, message, fix_hint = null, findings = null, extra = {} }) {
  const primary = makeFinding({ ok: false, code, file, line, message, fix_hint });
  const list = findings ?? [primary];
  return emitResult(jsonMode, exitCode, { ...primary, ...extra, findings: list });
}

function succeed(jsonMode, { code = 'OK', file = '.collet/ledger.jsonl', line = 1, message, extra = {}, human = null }) {
  const base = makeFinding({ ok: true, code, file, line, message, fix_hint: null });
  return emitResult(jsonMode, 0, { ...base, ...extra }, human);
}

function readRoadmapEntry(roadmapPath, foremanId) {
  const raw = readFileSync(roadmapPath, 'utf8');
  const lines = raw.split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    const trimmed = lines[i].trim();
    if (!trimmed) continue;
    let obj;
    try {
      obj = JSON.parse(trimmed);
    } catch {
      continue;
    }
    if (obj && typeof obj === 'object' && obj.id !== undefined && String(obj.id) === String(foremanId)) {
      return { entry: obj, line: i + 1 };
    }
  }
  return null;
}

function extractVerifyCommand(entry) {
  if (typeof entry?.verify === 'string' && entry.verify.trim()) return entry.verify.trim();
  if (Array.isArray(entry?.verify)) {
    const cmds = entry.verify.filter((item) => typeof item === 'string' && item.trim()).map((item) => item.trim());
    if (cmds.length) return cmds.join(' && ');
  }
  return null;
}

async function loadScopeModule(root) {
  const custom = join(root, COLLET, 'checks', 'scope.mjs');
  if (existsSync(custom)) {
    try {
      const mod = await import(pathToFileURL(custom).href);
      if (typeof mod?.live === 'function') return mod;
    } catch {
      /* fall back to plugin scope */
    }
  }
  return builtinScope;
}

async function loadCustomChecks(root, { includeDiscarded = false } = {}) {
  const dir = join(root, COLLET, 'checks');
  if (!existsSync(dir)) return [];
  const discarded = includeDiscarded ? new Set() : discardedCheckIds(root);
  const files = readdirSync(dir)
    .filter((name) => name.endsWith('.mjs') && name !== 'run.mjs' && name !== 'scope.mjs' && !discarded.has(name))
    .sort();
  const loaded = [];
  for (const file of files) {
    try {
      const mod = await import(pathToFileURL(join(dir, file)).href);
      const id = mod?.id ?? file.replace(/\.mjs$/, '');
      if (discarded.has(id)) continue;
      loaded.push({ file, module: mod });
    } catch (error) {
      loaded.push({ file, broken: String(error.message) });
    }
  }
  return loaded;
}

async function runLiveChecks(root, task, { strict = false, editions = [] } = {}) {
  const settings = readConfig(root) ?? {};
  const findings = [];
  const summary = [];
  let failed = 0;
  let skipped = 0;
  const cache = new Map();
  const seenIds = new Set();

  // 1. Scope check when a task is open.
  if (task) {
    const scopeMod = await loadScopeModule(root);
    const id = scopeMod.id ?? 'scope';
    seenIds.add(id);
    const result = scopeMod.live({ root, task, cache });
    if (result?.skipped === true) {
      skipped += 1;
      summary.push(`skip ${id} — ${result.reason}`);
      if (strict) {
        findings.push(
          makeFinding({
            ok: false,
            code: 'CHECK_SKIPPED',
            file: '.',
            line: 1,
            message: `${id}: ${result.reason}`,
            fix_hint: 'Ensure Git and a committed HEAD are available before running strict live checks.',
          })
        );
      }
    } else if (result?.fires) {
      failed += 1;
      summary.push(`fail ${id} — ${result.reason}`);
      const firstFile = /:\s*([^,\s]+)/.exec(result.reason ?? '')?.[1] ?? '.';
      findings.push(
        makeFinding({
          ok: false,
          code: 'SCOPE_VIOLATION',
          file: firstFile,
          line: 1,
          message: result.reason,
          fix_hint: `Revert out-of-scope edits or widen the task if needed: collet widen --add ${firstFile} --why "<reason>"`,
        })
      );
    } else {
      summary.push(`ok   ${id} — ${result?.reason ?? 'ok'}`);
    }
  }

  // 2. Custom project checks in .collet/checks/*.mjs (if any).
  for (const { file, module: mod, broken } of await loadCustomChecks(root)) {
    const id = mod?.id ?? file.replace(/\.mjs$/, '');
    seenIds.add(id);
    if (broken || typeof mod?.live !== 'function') {
      skipped += 1;
      const reason = broken ?? 'no live check';
      summary.push(`skip ${id} — ${reason}`);
      if (strict) {
        findings.push(
          makeFinding({
            ok: false,
            code: 'CHECK_SKIPPED',
            file: `.collet/checks/${file}`,
            line: 1,
            message: `${id}: ${reason}`,
            fix_hint: `Export a synchronous live() function from .collet/checks/${file}.`,
          })
        );
      }
      continue;
    }
    let result;
    try {
      result = mod.live({ root, task, cache });
    } catch (error) {
      failed += 1;
      summary.push(`fail ${id} — threw: ${String(error.message)}`);
      findings.push(
        makeFinding({
          ok: false,
          code: 'CHECK_THREW',
          file: `.collet/checks/${file}`,
          line: 1,
          message: `${id} threw: ${String(error.message)}`,
          fix_hint: `Fix the exception in .collet/checks/${file}.`,
        })
      );
      continue;
    }
    if (!result || typeof result !== 'object' || typeof result.then === 'function' || (result.skipped !== true && typeof result.fires !== 'boolean')) {
      failed += 1;
      summary.push(`fail ${id} — live() must return a synchronous result with fires: boolean or skipped: true`);
      findings.push(
        makeFinding({
          ok: false,
          code: 'CHECK_INVALID_RESULT',
          file: `.collet/checks/${file}`,
          line: 1,
          message: `${id}: live() returned an invalid verdict`,
          fix_hint: `Return { fires: boolean, reason: string } or { skipped: true, reason: string } synchronously.`,
        })
      );
      continue;
    }
    if (result.skipped === true) {
      skipped += 1;
      summary.push(`skip ${id} — ${result.reason}`);
      if (strict) {
        findings.push(
          makeFinding({
            ok: false,
            code: 'CHECK_SKIPPED',
            file: `.collet/checks/${file}`,
            line: 1,
            message: `${id}: ${result.reason}`,
            fix_hint: `Restore the missing input or baseline needed by ${id}.`,
          })
        );
      }
    } else if (result.fires) {
      failed += 1;
      summary.push(`fail ${id} — ${result.reason}`);
      findings.push(
        makeFinding({
          ok: false,
          code: `CHECK_${String(id).toUpperCase().replace(/[^A-Z0-9]+/g, '_')}`,
          file: result.file ?? '.',
          line: result.line ?? 1,
          message: result.reason,
          fix_hint: result.fix_hint ?? `Fix the violation reported by ${id}.`,
        })
      );
    } else {
      summary.push(`ok   ${id} — ${result.reason}`);
    }
  }

  // 3. Zero-Mount plugin catalogue checks directly from catalogue/*.json.
  const cfgEditions = editions.length
    ? editions
    : Array.isArray(settings.editions)
      ? settings.editions.filter((id) => typeof id === 'string')
      : [];
  const enabled = Array.isArray(settings.enabled_checks) ? settings.enabled_checks.filter((id) => typeof id === 'string') : [];
  const removed = Array.isArray(settings.removed_checks) ? settings.removed_checks.filter((id) => typeof id === 'string') : [];
  const specs = zeroMountSpecs(root, { editions: cfgEditions, enabled, removed });

  for (const spec of specs) {
    if (seenIds.has(spec.id)) continue;
    const result = liveSource({ root, task, cache, alwaysOn: true, detailed: true }, spec);
    if (result.skipped === true) {
      skipped += 1;
      summary.push(`skip ${spec.id} — ${result.reason}`);
      if (strict) {
        findings.push(
          makeFinding({
            ok: false,
            code: 'CHECK_SKIPPED',
            file: '.',
            line: 1,
            message: `${spec.id}: ${result.reason}`,
            fix_hint: 'Ensure Git and a committed HEAD are available so live source checks can compare against HEAD.',
          })
        );
      }
    } else if (result.fires) {
      failed += 1;
      summary.push(`fail ${spec.id} — ${result.reason}`);
      findings.push(
        makeFinding({
          ok: false,
          code: result.code ?? `SOURCE_${String(spec.id).toUpperCase().replace(/[^A-Z0-9]+/g, '_')}`,
          file: result.file ?? '.',
          line: result.line ?? 1,
          message: result.reason,
          fix_hint: result.fix_hint ?? `Fix the anti-shortcut pattern flagged by ${spec.id}.`,
        })
      );
    } else {
      summary.push(`ok   ${spec.id} — ${result.reason}`);
    }
  }

  // 4. Net test-deletion check against HEAD (shares `cache` with liveSource).
  if (!seenIds.has('deleted-test') && !removed.includes('deleted-test')) {
    const delResult = liveDeletedTests({ root, cache, detailed: true });
    if (delResult.skipped === true) {
      skipped += 1;
      summary.push(`skip deleted-test — ${delResult.reason}`);
      if (strict) {
        findings.push(
          makeFinding({
            ok: false,
            code: 'CHECK_SKIPPED',
            file: '.',
            line: 1,
            message: `deleted-test: ${delResult.reason}`,
            fix_hint: 'Ensure Git and a committed HEAD are available so live checks can compare against HEAD.',
          })
        );
      }
    } else if (delResult.fires) {
      failed += 1;
      summary.push(`fail deleted-test — ${delResult.reason}`);
      findings.push(
        makeFinding({
          ok: false,
          code: delResult.code ?? 'SOURCE_DELETED_TEST',
          file: delResult.file ?? '.',
          line: delResult.line ?? 1,
          message: delResult.reason,
          fix_hint: delResult.fix_hint ?? 'Restore the deleted test(s) and fix the failure instead of deleting coverage.',
        })
      );
    } else {
      summary.push(`ok   deleted-test — ${delResult.reason}`);
    }
  }

  const ok = failed === 0 && (!strict || skipped === 0);
  return { ok, failed, skipped, findings, summary };
}

async function runAdmissionChecks(root, { editions = [] } = {}) {
  const settings = readConfig(root) ?? {};
  const cfgEditions = editions.length
    ? editions
    : Array.isArray(settings.editions)
      ? settings.editions.filter((id) => typeof id === 'string')
      : [];
  const catalogues = cfgEditions.length ? detectCatalogues(root, cfgEditions) : detectCatalogues(root);
  const selected = catalogues.length ? catalogues : allCatalogues();
  const findings = [];
  const summary = [];
  const customAdmitted = [];
  const tmp = mkdtempSync(join(tmpdir(), 'collet-admit-'));
  try {
    for (const cat of selected) {
      for (const item of cat.classes) {
        const id = `${cat.id}.${item.id}`;
        const { title, paths, exclude, patterns, stripComments, stripStrings, perLine, detectors, remedy } = item;
        const spec = { id, title, paths, exclude, patterns, stripComments, stripStrings, perLine, detectors, remedy, commentSyntax: cat.commentSyntax };
        const examples = [{ ...item.fixtures, id: '' }, ...(item.fixtures.additional ?? [])];
        const problems = [];
        for (const example of examples) {
          const samplePath = example.path ?? item.paths[0].replace(/\{([^}]+)\}/g, (_, choices) => choices.split(',')[0]).replace(/\*\*\//g, '').replace(/\*/g, 'fixture');
          const nearPath = example.nearMissPath ?? samplePath;
          const v = checkSource(
            { root: tmp, task: { id: 't1', status: 'in_progress', scope: ['**'] }, call: { tool: 'Write', input: { file_path: samplePath, content: example.violation } }, alwaysOn: true },
            spec
          );
          if (v?.skipped || !v?.fires) problems.push(`violation fixture did not fire (${v?.reason ?? 'no result'})`);
          const n = checkSource(
            { root: tmp, task: { id: 't1', status: 'in_progress', scope: ['**'] }, call: { tool: 'Write', input: { file_path: nearPath, content: example.nearMiss } }, alwaysOn: true },
            spec
          );
          if (n?.skipped || n?.fires) problems.push(`near-miss fixture fired (${n?.reason ?? 'no result'})`);
        }
        if (problems.length) {
          summary.push(`FAIL ${id} — ${problems.join('; ')}`);
          findings.push(
            makeFinding({
              ok: false,
              code: 'ADMISSION_FAILED',
              file: `catalogue/${cat.id}.json`,
              line: 1,
              message: `${id}: ${problems.join('; ')}`,
              fix_hint: `Fix the patterns or fixtures for ${id} in catalogue/${cat.id}.json.`,
            })
          );
        } else {
          summary.push(`ok   ${id} — ${examples.length} violation(s) caught, ${examples.length} near miss(es) left alone`);
        }
      }
    }

    // Also admit project custom checks in `.collet/checks/*.mjs` directly in Zero-Mount.
    const checksDir = join(root, COLLET, 'checks');
    if (existsSync(checksDir)) {
      const allFixtures = readdirSync(checksDir).filter((name) => name.endsWith('.json') && name !== 'discarded.json');
      const customChecks = await loadCustomChecks(root, { includeDiscarded: true });
      const discarded = [];
      for (const { file, module: mod, broken } of customChecks) {
        const id = mod?.id ?? file.replace(/\.mjs$/, '');
        if (broken || typeof mod?.check !== 'function') {
          const why = broken ?? 'no check() export';
          summary.push(`FAIL ${id} — could not load: ${why}`);
          discarded.push({ id, why });
          findings.push(
            makeFinding({
              ok: false,
              code: 'ADMISSION_FAILED',
              file: `.collet/checks/${file}`,
              line: 1,
              message: `${id}: could not load (${why})`,
              fix_hint: `Export a synchronous check() function from .collet/checks/${file}.`,
            })
          );
          continue;
        }
        const violations = allFixtures.filter((name) => name.startsWith(`${id}.violation`));
        const nearMisses = allFixtures.filter((name) => name.startsWith(`${id}.nearmiss`));
        if (!violations.length || !nearMisses.length) {
          summary.push(`FAIL ${id} — needs at least one .violation and one .nearmiss fixture`);
          discarded.push({ id, why: 'no fixture pair' });
          findings.push(
            makeFinding({
              ok: false,
              code: 'ADMISSION_FAILED',
              file: `.collet/checks/${file}`,
              line: 1,
              message: `${id}: needs at least one .violation and one .nearmiss fixture`,
              fix_hint: `Add ${id}.violation.json and ${id}.nearmiss.json under .collet/checks/.`,
            })
          );
          continue;
        }
        const problems = [];
        for (const [names, expectation] of [
          [violations, true],
          [nearMisses, false],
        ]) {
          for (const name of names) {
            let fixture;
            try {
              fixture = JSON.parse(readFileSync(join(checksDir, name), 'utf8'));
            } catch (error) {
              problems.push(`${name} does not parse: ${String(error.message)}`);
              continue;
            }
            const fixtureRoot = mkdtempSync(join(tmpdir(), 'collet-custom-'));
            try {
              const setup = fixture.setup ?? [];
              const entries = Array.isArray(setup)
                ? setup.map((p) => [p, '// fixture\n'])
                : Object.entries(setup);
              for (const [p, content] of entries) {
                mkdirSync(dirname(join(fixtureRoot, p)), { recursive: true });
                writeFileSync(join(fixtureRoot, p), content, 'utf8');
              }
              let result;
              try {
                result = mod.check({ root: fixtureRoot, task: fixture.task, call: fixture.call });
              } catch (error) {
                problems.push(`${name} threw: ${String(error.message)}`);
                continue;
              }
              if (Boolean(result?.fires) !== expectation) {
                problems.push(
                  expectation
                    ? `${name} did not fire (a violation it misses is not a check)`
                    : `${name} fired (${result?.reason}) — a near miss it catches is a false alarm`
                );
              }
            } finally {
              rmSync(fixtureRoot, { recursive: true, force: true });
            }
          }
        }
        if (problems.length) {
          summary.push(`FAIL ${id} — ${problems.join('; ')}`);
          discarded.push({ id, why: problems });
          findings.push(
            makeFinding({
              ok: false,
              code: 'ADMISSION_FAILED',
              file: `.collet/checks/${file}`,
              line: 1,
              message: `${id}: ${problems.join('; ')}`,
              fix_hint: `Fix .collet/checks/${file} or its fixtures until every violation fires and every near miss stays silent.`,
            })
          );
        } else {
          customAdmitted.push(id);
          summary.push(`ok   ${id} — ${violations.length} violation(s) caught, ${nearMisses.length} near miss(es) left alone`);
        }
      }
      const discardedPath = join(checksDir, 'discarded.json');
      if (discarded.length) {
        writeFileSync(discardedPath, JSON.stringify({ at: new Date().toISOString(), discarded }, null, 2), 'utf8');
      } else {
        rmSync(discardedPath, { force: true });
      }
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
  return {
    ok: findings.length === 0,
    findings,
    summary,
    editions: selected.map((c) => c.id),
    custom_checks: customAdmitted,
  };
}

export async function main(argv = process.argv.slice(2), cwd = process.cwd()) {
  const wantJson = argv.includes('--json');

  let args;
  try {
    args = parseFlags(argv);
  } catch (err) {
    return fail(wantJson, 2, {
      code: err.code ?? 'CLI_USAGE_ERROR',
      message: err.message ?? String(err),
      fix_hint: err.fix_hint ?? 'Run `collet help` for usage.',
    });
  }

  const [rawCmd, ...posRest] = args.positional;
  args.positional = posRest;

  if (args.help || !rawCmd || rawCmd === 'help') {
    return succeed(args.json, {
      code: 'OK',
      file: '.',
      line: 1,
      message: 'Collet 1.0 Zero-Mount CLI',
      extra: { usage: usageText() },
      human: usageText(),
    });
  }

  const root = resolveProjectRoot(args.root, cwd);
  const tasks = colletLedger(root);
  const task = openTask(root);
  const settings = readConfig(root) ?? {};

  switch (rawCmd) {
    case 'add': {
      const accept = args.accept ?? filled(settings.accept);
      const scope = listCsv(args.scope);
      if (!args.title || !args.why || !scope.length || !accept) {
        return fail(args.json, 2, {
          code: !accept ? 'MISSING_ACCEPT' : !scope.length ? 'MISSING_SCOPE' : 'MISSING_REQUIRED_FLAGS',
          file: '.collet/ledger.jsonl',
          line: 1,
          message: 'add needs --title, --why, --scope (repeatable) and an accept command (--accept or config.accept).',
          fix_hint: 'Run `collet add --title "..." --why "..." --scope "src/**" --accept "<test command>"`.',
        });
      }
      const hidden = checkUnseen([
        ['--title', args.title],
        ['--why', args.why],
        ...scope.map((p) => [pathField('--scope', p), p]),
        [args.accept ? '--accept' : 'the accept command in .collet/config.json', accept],
        ...(args.foreman === null ? [] : [['--foreman', args.foreman]]),
      ]);
      if (hidden.length) {
        return fail(args.json, 2, {
          code: 'HIDDEN_CHARACTERS',
          file: '.collet/ledger.jsonl',
          line: 1,
          message: `${hidden.join(' ')} No task was opened.`,
          fix_hint: 'Retype the arguments without invisible Unicode characters.',
        });
      }
      if (args.foreman !== null && !FOREMAN_ID.test(args.foreman)) {
        return fail(args.json, 2, {
          code: 'INVALID_FOREMAN_ID',
          file: '.collet/ledger.jsonl',
          line: 1,
          message: '--foreman takes an entry id such as 189: letters, digits, ".", "_" or "-", up to 64 characters.',
          fix_hint: 'Pass a valid Foreman id (e.g. --foreman 1388).',
        });
      }
      if (task) {
        return fail(args.json, 2, {
          code: 'TASK_ALREADY_OPEN',
          file: '.collet/ledger.jsonl',
          line: tasks.length || 1,
          message: `task ${task.id} is still open. Close or drop it before opening another.`,
          fix_hint: 'Run `collet close --left-out "..." --unverified "..."` or `collet drop --why "<reason>"`.',
        });
      }
      const harness = harnessEntries(scope);
      if (harness.length) {
        return fail(args.json, 2, {
          code: 'HARNESS_PATH_FORBIDDEN',
          file: harness[0],
          line: 1,
          message: `${harness.join(', ')}: the harness's own files cannot join a task, so no task was opened.`,
          fix_hint: 'Remove .collet/* entries from --scope and edit harness files with no task open.',
        });
      }
      const { scope: closed, added } = expandScope(root, scope);
      const entry = {
        id: nextId(tasks),
        title: args.title,
        ...(args.foreman === null ? {} : { foreman: args.foreman }),
        why: args.why,
        status: 'in_progress',
        scope: closed,
        accept,
        opened: new Date().toISOString().slice(0, 10),
        widenings: [],
        left_out: null,
        unverified: null,
      };
      writeLedger(root, [...tasks, entry]);
      const human = [describeTask(entry)];
      if (added.length) {
        human.push(`\n  ${added.length} file(s) added to the scope because the files named import them:`);
        for (const item of added) human.push(`    ${item.path}  (${item.why})`);
      }
      return succeed(args.json, {
        code: 'OK',
        file: '.collet/ledger.jsonl',
        line: tasks.length + 1,
        message: `Task ${entry.id} opened.`,
        extra: { task: entry, added_scope: added },
        human,
      });
    }

    case 'bind': {
      const foremanId = args.id ?? args.positional[0] ?? null;
      if (!foremanId) {
        return fail(args.json, 2, {
          code: 'MISSING_FOREMAN_ID',
          file: 'ROADMAP.jsonl',
          line: 1,
          message: 'bind needs a Foreman entry id.',
          fix_hint: 'Run `collet bind <foreman-id> [--scope "src/**"] [--accept "<test command>"]`.',
        });
      }
      const idHidden = checkUnseen([['<foreman-id>', foremanId]]);
      if (idHidden.length) {
        return fail(args.json, 2, {
          code: 'HIDDEN_CHARACTERS',
          file: 'ROADMAP.jsonl',
          line: 1,
          message: `${idHidden.join(' ')} No task was opened.`,
          fix_hint: 'Pass the Foreman entry id without invisible Unicode characters.',
        });
      }
      if (!FOREMAN_ID.test(foremanId)) {
        return fail(args.json, 2, {
          code: 'INVALID_FOREMAN_ID',
          file: 'ROADMAP.jsonl',
          line: 1,
          message: `Invalid Foreman id ${JSON.stringify(foremanId)}: must start with a letter or digit and use only letters, digits, ".", "_" or "-".`,
          fix_hint: 'Pass a valid Foreman entry id from ROADMAP.jsonl (e.g. `collet bind 1388`).',
        });
      }
      if (task) {
        if (task.foreman === foremanId) {
          return succeed(args.json, {
            code: 'ALREADY_BOUND',
            file: '.collet/ledger.jsonl',
            line: tasks.length || 1,
            message: `Task ${task.id} is already bound to Foreman entry ${foremanId}.`,
            extra: { task },
            human: describeTask(task),
          });
        }
        return fail(args.json, 2, {
          code: 'TASK_ALREADY_OPEN',
          file: '.collet/ledger.jsonl',
          line: tasks.length || 1,
          message: `task ${task.id} is still open. Close or drop it before binding Foreman entry ${foremanId}.`,
          fix_hint: 'Run `collet close --left-out "..." --unverified "..."` or `collet drop --why "<reason>"`.',
        });
      }
      const roadmapFile = args.roadmap ? resolve(cwd, args.roadmap) : join(root, 'ROADMAP.jsonl');
      const roadmapRel = args.roadmap ? args.roadmap.replace(/\\/g, '/') : 'ROADMAP.jsonl';
      if (!existsSync(roadmapFile)) {
        return fail(args.json, 2, {
          code: 'ROADMAP_NOT_FOUND',
          file: roadmapRel,
          line: 1,
          message: `ROADMAP.jsonl not found at ${roadmapRel}.`,
          fix_hint: 'Run `collet bind` from a repository with ROADMAP.jsonl, pass `--roadmap <path>`, or use `collet add`.',
        });
      }
      const found = readRoadmapEntry(roadmapFile, foremanId);
      if (!found) {
        return fail(args.json, 2, {
          code: 'FOREMAN_ENTRY_NOT_FOUND',
          file: roadmapRel,
          line: 1,
          message: `Foreman entry ${foremanId} was not found in ${roadmapRel}.`,
          fix_hint: `Check the id in ${roadmapRel} or pass an existing entry id to \`collet bind <id>\`.`,
        });
      }
      const { entry: fm, line: fmLine } = found;
      const title = typeof fm.title === 'string' && fm.title.trim() ? fm.title.trim() : `Foreman ${foremanId}`;
      const why = (typeof fm.why === 'string' && fm.why.trim()) || (typeof fm.what === 'string' && fm.what.trim()) || title;
      const explicitScope = listCsv(args.scope);
      const roadmapTouches = Array.isArray(fm.planned_touches)
        ? fm.planned_touches.filter((item) => typeof item === 'string' && item.trim()).map((item) => item.trim())
        : [];
      const scope = explicitScope.length ? explicitScope : roadmapTouches;
      if (!scope.length) {
        return fail(args.json, 2, {
          code: 'MISSING_SCOPE',
          file: roadmapRel,
          line: fmLine,
          message: `Foreman entry ${foremanId} has no planned_touches and no --scope was provided.`,
          fix_hint: `Pass --scope explicitly: collet bind ${foremanId} --scope "src/**"`,
        });
      }
      const accept = args.accept ?? extractVerifyCommand(fm) ?? filled(settings.accept);
      if (!accept) {
        return fail(args.json, 2, {
          code: 'MISSING_ACCEPT',
          file: roadmapRel,
          line: fmLine,
          message: `Foreman entry ${foremanId} has no verify command and neither --accept nor .collet/config.json accept is set.`,
          fix_hint: `Pass --accept explicitly: collet bind ${foremanId} --accept "<test command>"`,
        });
      }
      const hidden = checkUnseen([
        ['title', title],
        ['why', why],
        ...scope.map((p) => [pathField('scope', p), p]),
        ['accept', accept],
      ]);
      if (hidden.length) {
        return fail(args.json, 2, {
          code: 'HIDDEN_CHARACTERS',
          file: roadmapRel,
          line: fmLine,
          message: `${hidden.join(' ')} No task was opened.`,
          fix_hint: 'Remove invisible Unicode characters from the Foreman entry or CLI flags.',
        });
      }
      const harness = harnessEntries(scope);
      if (harness.length) {
        return fail(args.json, 2, {
          code: 'HARNESS_PATH_FORBIDDEN',
          file: harness[0],
          line: fmLine,
          message: `${harness.join(', ')}: the harness's own files cannot join a task.`,
          fix_hint: `Pass --scope without .collet/* entries: collet bind ${foremanId} --scope "<paths>"`,
        });
      }
      const { scope: closed, added } = expandScope(root, scope);
      const entry = {
        id: nextId(tasks),
        title,
        foreman: String(foremanId),
        why,
        status: 'in_progress',
        scope: closed,
        accept,
        opened: new Date().toISOString().slice(0, 10),
        widenings: [],
        left_out: null,
        unverified: null,
      };
      writeLedger(root, [...tasks, entry]);
      const human = [describeTask(entry)];
      if (added.length) {
        human.push(`\n  ${added.length} file(s) added to the scope because the files named import them:`);
        for (const item of added) human.push(`    ${item.path}  (${item.why})`);
      }
      return succeed(args.json, {
        code: 'OK',
        file: '.collet/ledger.jsonl',
        line: tasks.length + 1,
        message: `Task ${entry.id} bound to Foreman entry ${foremanId}.`,
        extra: { task: entry, foreman_entry: { id: String(foremanId), line: fmLine }, added_scope: added },
        human,
      });
    }

    case 'status': {
      const detected = detectCatalogues(root).map((c) => c.id);
      if (!task) {
        return succeed(args.json, {
          code: 'NO_OPEN_TASK',
          file: '.collet/ledger.jsonl',
          line: 1,
          message: 'no task open — live anti-shortcut checks stay active; scope enforcement starts when a task is opened',
          extra: { task: null, editions: detected, refuse_out_of_scope_writes: settings.refuse_out_of_scope_writes !== false },
          human: 'no task open — live anti-shortcut checks stay active; scope enforcement starts when a task is opened',
        });
      }
      const denials = recentDenials(root, task.id);
      const unfinished = unfinishedCalls(root, task.id);
      const evaluated = evaluateSteps(root, task);
      const human = [describeTask(task)];
      if (evaluated.steps.length) {
        const icon = (s) => (s === 'verified' ? '[x]' : s === 'failed' ? '[!]' : s === 'stale' ? '[~]' : '[ ]');
        human.push(`  steps:  ${evaluated.steps.map((s) => `${icon(s.status)} ${s.command} (${s.status})`).join(' · ')}`);
      }
      if (denials.length) {
        human.push(`\n  last ${denials.length} refusal(s):`);
        for (const line of denials) {
          const where = line.call ? ` [${line.call}]` : '';
          human.push(`    ${line.at?.slice(0, 19) ?? ''}${where}  ${line.reason}`);
        }
      }
      if (unfinished.length) {
        human.push(`\n  ${unfinished.length} guard call(s) did not finish, so the host may have run them unjudged:`);
        for (const line of unfinished) human.push(`    ${line.at.slice(0, 19)}  ${line.tool} ${line.call}`);
      }
      return succeed(args.json, {
        code: 'OK',
        file: '.collet/ledger.jsonl',
        line: tasks.length || 1,
        message: `Task ${task.id} is open (${task.title}).`,
        extra: {
          task,
          editions: detected,
          refuse_out_of_scope_writes: settings.refuse_out_of_scope_writes !== false,
          steps: evaluated.steps,
          tree_digest: evaluated.state.digest,
          changed_files: evaluated.state.changedFiles,
          partial_runs: evaluated.partial_runs,
          close_failures: evaluated.close_failures,
          denials,
          unfinished,
        },
        human,
      });
    }

    case 'statusline': {
      if (!task || existsSync(join(root, COLLET, 'off'))) {
        if (args.json) {
          return succeed(true, {
            code: 'NO_OPEN_TASK',
            file: '.collet/ledger.jsonl',
            line: 1,
            message: '',
            extra: { statusline: '' },
          });
        }
        return 0;
      }
      const evaluated = evaluateSteps(root, task);
      const verifiedCount = evaluated.steps.filter((s) => s.status === 'verified').length;
      const hasStale = evaluated.steps.some((s) => s.status === 'stale');
      const hasFailed = evaluated.steps.some((s) => s.status === 'failed');
      const stateTag = hasFailed ? 'failed' : hasStale ? 'stale' : verifiedCount === evaluated.steps.length && evaluated.steps.length > 0 ? 'verified' : 'pending';
      const blockedCount = taskRefusals(guardLog(root), task.id).length;
      const line = `collet ${task.id} · ${verifiedCount}/${evaluated.steps.length} steps (${stateTag})${blockedCount ? ` · ${blockedCount} blocked` : ''}`;
      return succeed(args.json, {
        code: 'OK',
        file: '.collet/ledger.jsonl',
        line: tasks.length || 1,
        message: line,
        extra: { statusline: line, task_id: task.id, verified: verifiedCount, total: evaluated.steps.length, state: stateTag, blocked: blockedCount },
        human: line,
      });
    }

    case 'list': {
      return succeed(args.json, {
        code: 'OK',
        file: '.collet/ledger.jsonl',
        line: 1,
        message: `${tasks.length} task(s) in ledger.`,
        extra: { tasks },
        human: tasks.map((entry) => `${describeTask(entry)}\n`).join('\n'),
      });
    }

    case 'widen': {
      if (!task) {
        return fail(args.json, 2, {
          code: 'NO_OPEN_TASK',
          file: '.collet/ledger.jsonl',
          line: 1,
          message: 'no task open to widen',
          fix_hint: 'Open a task first with `collet add ...` or `collet bind <foreman-id>`.',
        });
      }
      const added = listCsv(args.add);
      if (!added.length || !args.why) {
        return fail(args.json, 2, {
          code: 'MISSING_REQUIRED_FLAGS',
          file: '.collet/ledger.jsonl',
          line: tasks.length || 1,
          message: 'widen needs --add <path> (repeatable) and --why "<reason>"',
          fix_hint: 'Run `collet widen --add <path> --why "<reason>"`.',
        });
      }
      const hidden = checkUnseen([...added.map((p) => [pathField('--add', p), p]), ['--why', args.why]]);
      if (hidden.length) {
        return fail(args.json, 2, {
          code: 'HIDDEN_CHARACTERS',
          file: '.collet/ledger.jsonl',
          line: tasks.length || 1,
          message: `${hidden.join(' ')} Nothing was widened.`,
          fix_hint: 'Retype --add and --why without invisible Unicode characters.',
        });
      }
      const harness = harnessEntries(added);
      if (harness.length) {
        return fail(args.json, 2, {
          code: 'HARNESS_PATH_FORBIDDEN',
          file: harness[0],
          line: tasks.length || 1,
          message: `${harness.join(', ')}: the harness's own files cannot join a task, so nothing was widened.`,
          fix_hint: 'Finish and close or drop the open task before editing harness files.',
        });
      }
      const entry = tasks.filter((item) => item.status === 'in_progress').pop();
      const { scope: closed, added: pulled } = expandScope(
        root,
        [...new Set([...(entry.scope ?? []), ...added])],
        added
      );
      const today = new Date().toISOString().slice(0, 10);
      entry.scope = closed;
      entry.widenings = [
        ...(entry.widenings ?? []),
        ...added.map((p) => ({ path: p, why: args.why, at: today })),
        ...pulled.map((item) => ({ path: item.path, why: item.why, at: today })),
      ];
      writeLedger(root, tasks);
      const human = [`scope widened: ${entry.scope.join(', ')}`];
      if (pulled.length) {
        human.push(`\n  ${pulled.length} file(s) came with them, because the files named import them:`);
        for (const item of pulled) human.push(`    ${item.path}  (${item.why})`);
      }
      return succeed(args.json, {
        code: 'OK',
        file: '.collet/ledger.jsonl',
        line: tasks.length || 1,
        message: `Task ${entry.id} scope widened.`,
        extra: { task: entry, added_scope: pulled },
        human,
      });
    }

    case 'drop': {
      if (!task) {
        return fail(args.json, 2, {
          code: 'NO_OPEN_TASK',
          file: '.collet/ledger.jsonl',
          line: 1,
          message: 'no task open to drop',
          fix_hint: 'Check `collet status`; there is no active task to abandon.',
        });
      }
      if (!args.why || !args.why.trim()) {
        return fail(args.json, 2, {
          code: 'MISSING_WHY',
          file: '.collet/ledger.jsonl',
          line: tasks.length || 1,
          message: 'drop needs --why "<reason>" explaining why the open task is abandoned.',
          fix_hint: 'Run `collet drop --why "<reason>"`.',
        });
      }
      const hidden = checkUnseen([['--why', args.why]]);
      if (hidden.length) {
        return fail(args.json, 2, {
          code: 'HIDDEN_CHARACTERS',
          file: '.collet/ledger.jsonl',
          line: tasks.length || 1,
          message: `${hidden.join(' ')} Task ${task.id} stays open.`,
          fix_hint: 'Retype --why without invisible Unicode characters.',
        });
      }
      const entry = tasks.filter((item) => item.status === 'in_progress').pop();
      entry.status = 'dropped';
      entry.dropped_why = args.why.trim();
      entry.closed = new Date().toISOString().slice(0, 10);
      writeLedger(root, tasks);
      rmSync(join(root, COLLET, 'handoff.md'), { force: true });
      clearTaskProof(root);
      pruneGuardLog(root, entry.id);
      return succeed(args.json, {
        code: 'OK',
        file: '.collet/ledger.jsonl',
        line: tasks.length || 1,
        message: `task ${entry.id} dropped (${entry.dropped_why}).`,
        extra: { task: entry },
        human: `task ${entry.id} dropped (${entry.dropped_why}).`,
      });
    }

    case 'close': {
      if (!task) {
        return fail(args.json, 2, {
          code: 'NO_OPEN_TASK',
          file: '.collet/ledger.jsonl',
          line: 1,
          message: 'no task open to close',
          fix_hint: 'Open a task first with `collet add ...` or `collet bind <foreman-id>`.',
        });
      }
      if (!args.leftOut || !args.unverified) {
        return fail(args.json, 2, {
          code: 'MISSING_REQUIRED_FLAGS',
          file: '.collet/ledger.jsonl',
          line: tasks.length || 1,
          message: 'close needs --left-out "<what you did not do>" and --unverified "<what nobody has checked>"',
          fix_hint: 'Run `collet close --left-out "nothing" --unverified "nothing"`.',
        });
      }
      const hidden = checkUnseen([
        ['--left-out', args.leftOut],
        ['--unverified', args.unverified],
      ]);
      if (hidden.length) {
        return fail(args.json, 2, {
          code: 'HIDDEN_CHARACTERS',
          file: '.collet/ledger.jsonl',
          line: tasks.length || 1,
          message: `${hidden.join(' ')} Task ${task.id} stays open; the accept command was not run.`,
          fix_hint: 'Retype --left-out and --unverified without invisible Unicode characters.',
        });
      }

      const checked = await runLiveChecks(root, task, { strict: true });
      if (!checked.ok) {
        const first = checked.findings[0] ?? makeFinding({
          ok: false,
          code: 'LIVE_CHECKS_FAILED',
          file: '.',
          line: 1,
          message: `Live checks failed. Task ${task.id} stays open.`,
          fix_hint: 'Resolve the failing live checks before closing.',
        });
        recordCloseFailure(root, task.id, first.code, first.message);
        if (!args.json) {
          for (const line of checked.summary) process.stdout.write(`${line}\n`);
        }
        return fail(args.json, 1, {
          code: first.code,
          file: first.file,
          line: first.line,
          message: `Live checks failed. Task ${task.id} stays open. ${first.message}`,
          fix_hint: first.fix_hint,
          findings: checked.findings,
        });
      }

      if (!args.json) {
        for (const line of checked.summary) process.stdout.write(`${line}\n`);
        process.stdout.write(`\nrunning accept command: ${task.accept}\n`);
      }
      const run = spawnSync(task.accept, {
        cwd: root,
        shell: true,
        encoding: 'utf8',
        stdio: args.json ? 'pipe' : 'inherit',
      });
      if (run.status !== 0) {
        const output = args.json ? `${run.stdout ?? ''}${run.stderr ?? ''}`.trim().slice(-2000) : undefined;
        recordCloseFailure(root, task.id, 'ACCEPT_FAILED', `accept command failed (exit ${run.status ?? 'null'})`);
        return fail(args.json, 1, {
          code: 'ACCEPT_FAILED',
          file: '.collet/ledger.jsonl',
          line: tasks.length || 1,
          message: `accept command failed (exit ${run.status ?? 'null'}). Task ${task.id} stays open.`,
          fix_hint: `Fix the failure and re-run \`${task.accept}\`, then run \`collet close ...\`.`,
          extra: { accept_exit: run.status, ...(output !== undefined ? { accept_output: output } : {}) },
        });
      }

      const allGuardEntries = guardLog(root);
      const entry = tasks.filter((item) => item.status === 'in_progress').pop();
      const receipt = buildCloseReceipt(root, entry, allGuardEntries);
      entry.status = 'done';
      entry.left_out = args.leftOut;
      entry.unverified = args.unverified;
      entry.closed = new Date().toISOString().slice(0, 10);
      entry.proof = receipt;
      writeLedger(root, tasks);

      if (!entry.foreman) {
        const unverifiedPath = join(root, COLLET, 'unverified.md');
        const header = existsSync(unverifiedPath)
          ? readFileSync(unverifiedPath, 'utf8').replace(/\s*$/, '')
          : '# Not checked\n';
        writeFileSync(
          unverifiedPath,
          `${header}\n- ${entry.closed} ${entry.id}: ${args.unverified}\n- ${entry.closed} ${entry.id} left out: ${args.leftOut}\n`,
          'utf8'
        );
      }

      rmSync(join(root, COLLET, 'handoff.md'), { force: true });
      clearTaskProof(root);
      const judgedAny = allGuardEntries.some((item) => item.start && item.task === entry.id);
      pruneGuardLog(root, entry.id);

      const human = [
        `task ${entry.id} closed. Nothing changed outside its files, and the accept command exited 0.`,
        ...formatReceiptLines(receipt),
      ];
      if (!judgedAny) {
        human.push('\n  The guard judged no call during this task, so its hooks may not be running in this host.');
        human.push('  The checks at close ran; no write or command was checked before it happened.');
      }
      if (entry.foreman) {
        const step = JSON.stringify({ id: entry.foreman, status: 'awaiting_acceptance', commit: '<commit sha>' });
        human.push(`Foreman entry ${entry.foreman}: commit this work, then run echo '${step}' | node <Foreman plugin root>/scripts/roadmap.js update-status`);
      }
      return succeed(args.json, {
        code: 'OK',
        file: '.collet/ledger.jsonl',
        line: tasks.length || 1,
        message: `task ${entry.id} closed.`,
        extra: { task: entry, proof: receipt, guard_judged: judgedAny, findings: [] },
        human,
      });
    }

    case 'check': {
      const editions = listCsv(args.edition);
      try {
        if (editions.length) detectCatalogues(root, editions);
      } catch (error) {
        return fail(args.json, 2, {
          code: 'UNKNOWN_EDITION',
          file: '.',
          line: 1,
          message: error.message,
          fix_hint: `Use one of: ${allCatalogues().map((c) => c.id).join(', ')}.`,
        });
      }

      if (args.live) {
        const checked = await runLiveChecks(root, task, { strict: args.strict, editions });
        if (!checked.ok) {
          const first = checked.findings[0] ?? makeFinding({
            ok: false,
            code: 'LIVE_CHECKS_FAILED',
            file: '.',
            line: 1,
            message: 'Live checks failed.',
            fix_hint: 'Fix the reported violations and rerun `collet check --live`.',
          });
          return fail(args.json, 1, {
            code: first.code,
            file: first.file,
            line: first.line,
            message: first.message,
            fix_hint: first.fix_hint,
            findings: checked.findings,
            extra: { failed: checked.failed, skipped: checked.skipped },
          });
        }
        return succeed(args.json, {
          code: 'OK',
          file: '.',
          line: 1,
          message: 'All live checks passed.',
          extra: { failed: checked.failed, skipped: checked.skipped, findings: [] },
          human: checked.summary,
        });
      }

      const admitted = await runAdmissionChecks(root, { editions });
      if (!admitted.ok) {
        const first = admitted.findings[0];
        return fail(args.json, 1, {
          code: first.code,
          file: first.file,
          line: first.line,
          message: first.message,
          fix_hint: first.fix_hint,
          findings: admitted.findings,
          extra: { editions: admitted.editions, custom_checks: admitted.custom_checks },
        });
      }
      return succeed(args.json, {
        code: 'OK',
        file: '.',
        line: 1,
        message: `All checks admitted (${[...admitted.editions, ...admitted.custom_checks].join(', ')}).`,
        extra: { editions: admitted.editions, custom_checks: admitted.custom_checks, findings: [] },
        human: admitted.summary,
      });
    }

    default:
      return fail(args.json, 2, {
        code: 'UNKNOWN_COMMAND',
        file: '.',
        line: 1,
        message: `Unknown command: ${rawCmd}`,
        fix_hint: 'Run `collet help` for available commands (add, bind, status, list, widen, close, drop, check).',
      });
  }
}

const realOrResolve = (p) => {
  try {
    return realpathSync(p);
  } catch {
    return resolve(p);
  }
};

const isMain = () => {
  if (!process.argv[1]) return false;
  const a = realOrResolve(process.argv[1]);
  const b = realOrResolve(fileURLToPath(import.meta.url));
  return process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b;
};

if (isMain()) {
  const code = await main(process.argv.slice(2));
  process.exit(code);
}
