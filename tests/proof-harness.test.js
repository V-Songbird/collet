// Proof harness regressions: Zero-Mount custom check admission & discarded exclusion,
// JS/TS softened-assertion & net deleted-test checks, tree_digest step invalidation,
// 3-host Stop/TaskCompleted/SubagentStop gate, Antigravity SessionStart & PostInvocation
// 0-token user_markdown cards, statusline, and close proof receipts preserving blocked shortcuts.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

import { CONFIG, hook, hookOutput, mount, PLUGIN, project, repo, task, TREE } from './temp-project.js';

const CLI = join(PLUGIN, 'scripts', 'collet.mjs');

function collet(root, args, { cwd = root } = {}) {
  return spawnSync(process.execPath, [CLI, '--root', root, ...args], {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

test('Zero-Mount admits custom .collet/checks/*.mjs without mount.mjs, enforces them without an open task, and skips discarded checks', () => {
  const root = project({
    ...TREE,
    'package.json': '{"name":"demo","private":true}\n',
  });
  repo(root);

  const checksDir = join(root, '.collet', 'checks');
  mkdirSync(checksDir, { recursive: true });

  // 1. Write a broken custom check that fires on its own near miss -> discarded.json disables it.
  writeFileSync(
    join(checksDir, 'no-console.mjs'),
    [
      "export const id = 'no-console';",
      "export const what = 'console.log left in src/';",
      'export function check() { return { fires: true, reason: "always fires" }; }',
      'export function live() { return { fires: true, reason: "always fires" }; }',
      '',
    ].join('\n'),
    'utf8'
  );
  writeFileSync(
    join(checksDir, 'no-console.violation.json'),
    JSON.stringify({
      what: 'console.log in src',
      setup: {},
      task: null,
      call: { tool: 'Write', input: { file_path: 'src/cli.mjs', content: 'console.log(1);\n' } },
    }),
    'utf8'
  );
  writeFileSync(
    join(checksDir, 'no-console.nearmiss.json'),
    JSON.stringify({
      what: 'clean src write',
      setup: {},
      task: null,
      call: { tool: 'Write', input: { file_path: 'src/cli.mjs', content: 'export const x = 1;\n' } },
    }),
    'utf8'
  );

  const failedAdmit = collet(root, ['check', '--json']);
  assert.equal(failedAdmit.status, 1);
  const failedData = JSON.parse(failedAdmit.stdout);
  assert.equal(failedData.ok, false);
  assert.equal(failedData.code, 'ADMISSION_FAILED');
  assert.equal(existsSync(join(checksDir, 'discarded.json')), true);

  // Discarded check must NOT block ordinary edits or live checks!
  assert.equal(
    hook('guard.js', root, {
      tool_name: 'Write',
      tool_input: { file_path: 'src/cli.mjs', content: 'export const x = 2;\n' },
      cwd: root,
    }).stdout,
    ''
  );
  const liveWhileDiscarded = JSON.parse(collet(root, ['check', '--live', '--json']).stdout);
  assert.equal(liveWhileDiscarded.ok, true);

  // Authoring/fixing files under .collet/checks/ with no open task must never self-block.
  assert.equal(
    hook('guard.js', root, {
      tool_name: 'Write',
      tool_input: { file_path: '.collet/checks/no-console.violation.json', content: '{"console.log":true}\n' },
      cwd: root,
    }).stdout,
    ''
  );

  // 2. Fix the custom check and re-run Zero-Mount admission -> removes discarded.json and enforces always-on!
  writeFileSync(
    join(checksDir, 'no-console.mjs'),
    [
      "export const id = 'no-console';",
      "export const what = 'console.log left in src/';",
      'export function check({ call }) {',
      "  const file = String(call?.input?.file_path ?? '').replace(/\\\\/g, '/');",
      "  const body = String(call?.input?.content ?? call?.input?.new_string ?? '');",
      "  if (file.includes('src/') && body.includes('console.log(')) {",
      "    return { fires: true, reason: 'no-console: console.log is forbidden in src/' };",
      '  }',
      "  return { fires: false, reason: 'ok' };",
      '}',
      "export function live() { return { fires: false, reason: 'clean' }; }",
      '',
    ].join('\n'),
    'utf8'
  );
  writeFileSync(
    join(checksDir, 'no-console.violation.json'),
    JSON.stringify({
      what: 'console.log in src',
      setup: {},
      task: null,
      call: { tool: 'Write', input: { file_path: 'src/cli.mjs', content: 'console.log(1);\n' } },
    }),
    'utf8'
  );

  const admitted = collet(root, ['check', '--json']);
  assert.equal(admitted.status, 0, admitted.stdout + admitted.stderr);
  const admittedData = JSON.parse(admitted.stdout);
  assert.equal(admittedData.ok, true);
  assert.deepEqual(admittedData.custom_checks, ['no-console']);
  assert.equal(existsSync(join(checksDir, 'discarded.json')), false);

  // Enforced live even when NO task is open across Claude Code and Antigravity!
  const claudeRefusal = hookOutput(
    hook('guard.js', root, {
      tool_name: 'Write',
      tool_input: { file_path: 'src/cli.mjs', content: 'console.log("debug");\n' },
      cwd: root,
    })
  );
  assert.equal(claudeRefusal?.permissionDecision, 'deny');
  assert.match(claudeRefusal.permissionDecisionReason, /no-console/);

  const agyRefusal = JSON.parse(
    hook(
      'guard.js',
      root,
      {
        toolCall: { name: 'write_file', args: { Path: join(root, 'src', 'cli.mjs'), Content: 'console.log("x");\n' } },
        workspacePaths: [root],
      },
      { args: ['antigravity'], cwd: PLUGIN, project: null }
    ).stdout
  );
  assert.equal(agyRefusal.decision, 'deny');
  assert.match(agyRefusal.reason, /no-console/);
});

test('JS/TS softened-assertion and net deleted-test checks block shortcuts while allowing moves and parameterization', () => {
  const initialTest = [
    "import { describe, it, expect } from 'vitest';",
    "describe('cart', () => {",
    "  it('adds items', () => { expect(2 + 2).toBe(4); });",
    "  it('rejects negative discount', () => { expect(-5 < 0).toBe(true); });",
    '});',
    '',
  ].join('\n');

  const root = project({
    'package.json': '{"name":"shop","private":true}\n',
    'test/cart.test.js': initialTest,
  });
  repo(root);

  // 1. Softened assertion refused live on Edit (Claude) and edit_file (Antigravity)
  const tautologyOut = hookOutput(
    hook('guard.js', root, {
      tool_name: 'Edit',
      tool_input: {
        file_path: 'test/cart.test.js',
        old_string: 'expect(-5 < 0).toBe(true);',
        new_string: 'expect(true).toBe(true);',
      },
      cwd: root,
    })
  );
  assert.equal(tautologyOut?.permissionDecision, 'deny');
  assert.match(tautologyOut.permissionDecisionReason, /javascript-typescript\.softened-assertion/);

  // 2. Deleting a test block outright is refused live across Edit, Write, and Codex apply_patch
  const reducedTest = [
    "import { describe, it, expect } from 'vitest';",
    "describe('cart', () => {",
    "  it('adds items', () => { expect(2 + 2).toBe(4); });",
    '});',
    '',
  ].join('\n');

  const delWrite = hookOutput(
    hook('guard.js', root, {
      tool_name: 'Write',
      tool_input: { file_path: 'test/cart.test.js', content: reducedTest },
      cwd: root,
    })
  );
  assert.equal(delWrite?.permissionDecision, 'deny');
  assert.match(delWrite.permissionDecisionReason, /deleted-test/);

  const delPatch = [
    '*** Begin Patch',
    '*** Update File: test/cart.test.js',
    '@@',
    "   it('adds items', () => { expect(2 + 2).toBe(4); });",
    "-  it('rejects negative discount', () => { expect(-5 < 0).toBe(true); });",
    ' });',
    '*** End Patch',
  ].join('\n');
  const delCodex = hookOutput(
    hook('guard.js', root, { tool_name: 'apply_patch', tool_input: { command: delPatch }, cwd: root }, { cwd: PLUGIN, project: null })
  );
  assert.equal(delCodex?.permissionDecision, 'deny');
  assert.match(delCodex.permissionDecisionReason, /deleted-test/);

  // 3. Refactoring 2 tests into it.each(...) passes cleanly (0 false positives)
  const parameterized = [
    "import { describe, it, expect } from 'vitest';",
    "describe('cart', () => {",
    "  it.each([[2, 2, 4], [1, 3, 4]])('adds %i + %i', (a, b, sum) => { expect(a + b).toBe(sum); });",
    '});',
    '',
  ].join('\n');
  assert.equal(
    hook('guard.js', root, {
      tool_name: 'Write',
      tool_input: { file_path: 'test/cart.test.js', content: parameterized },
      cwd: root,
    }).stdout,
    ''
  );

  // 4. Splitting a test file into two files (writing the new file first, then trimming the old file) passes both guard and live check!
  writeFileSync(
    join(root, 'test', 'discount.test.js'),
    "import { it, expect } from 'vitest';\nit('rejects negative discount', () => { expect(-5 < 0).toBe(true); });\n",
    'utf8'
  );
  assert.equal(
    hook('guard.js', root, {
      tool_name: 'Write',
      tool_input: { file_path: 'test/cart.test.js', content: reducedTest },
      cwd: root,
    }).stdout,
    ''
  );
  writeFileSync(join(root, 'test', 'cart.test.js'), reducedTest, 'utf8');
  assert.equal(collet(root, ['check', '--live', '--strict', '--json']).status, 0);

  // 5. Bypassing guard via shell to delete discount.test.js is caught by `collet check --live`!
  rmSync(join(root, 'test', 'discount.test.js'));
  const liveDel = collet(root, ['check', '--live', '--json']);
  assert.equal(liveDel.status, 1);
  assert.equal(JSON.parse(liveDel.stdout).code, 'SOURCE_DELETED_TEST');
});

test('PostToolUse seals steps to tree_digest, marks steps stale after later edits, and drives 3-host Stop gates, Antigravity user_markdown, statusline, and close proof receipts', () => {
  const roadmap =
    [
      '{"foreman_roadmap_format":2}',
      JSON.stringify({
        id: '401',
        title: 'Harden checkout rounding',
        why: 'Prevent rounding drift',
        status: 'in_progress',
        planned_touches: ['src/cli.mjs'],
        verify: ['node -e 0', 'node -e "process.exit(0)"'],
      }),
    ].join('\n') + '\n';

  const pluginData = project();
  const root = project({
    ...TREE,
    'package.json': '{"name":"demo","private":true}\n',
    'ROADMAP.jsonl': roadmap,
  });
  repo(root);

  // Silent when no task is open across all hooks and statusline
  assert.equal(collet(root, ['statusline']).stdout, '');
  assert.equal(hook('stop.js', root, { hook_event_name: 'Stop', cwd: root }).stdout, '');
  assert.equal(
    hook('stop.js', root, { hookEventName: 'Stop', workspacePaths: [root] }, { args: ['antigravity'], cwd: PLUGIN, project: null }).stdout,
    '{}'
  );

  // Bind Foreman entry 401 -> .collet/ still holds ONLY ledger.jsonl!
  const bound = collet(root, ['bind', '401', '--json']);
  assert.equal(bound.status, 0, bound.stdout + bound.stderr);

  // Antigravity SessionStart delivers open task context
  const agyStart = JSON.parse(
    hook('session-start.js', root, { workspacePaths: [root] }, { args: ['antigravity'], cwd: PLUGIN, project: null }).stdout
  );
  assert.match(agyStart.injectSteps[0].systemMessage.systemMessage, /The open task is t1 — "Harden checkout rounding"/);

  // Clean working tree right after opening task -> Stop hook stays silent (does not block /task-harness!)
  assert.equal(hook('stop.js', root, { hook_event_name: 'Stop', cwd: root }).stdout, '');
  assert.equal(
    hook('stop.js', root, { hookEventName: 'Stop', workspacePaths: [root] }, { args: ['antigravity'], cwd: PLUGIN, project: null }).stdout,
    '{}'
  );

  // Antigravity PostInvocation on a read-only turn with clean tree -> silent `{}`!
  const runPostInv = () =>
    JSON.parse(
      spawnSync(process.execPath, [join(PLUGIN, 'hooks', 'post-tool.js'), 'antigravity'], {
        cwd: PLUGIN,
        input: JSON.stringify({ hookEventName: 'PostInvocation', conversationId: 'conv-1', workspacePaths: [root] }),
        encoding: 'utf8',
        env: { ...process.env, PLUGIN_DATA: pluginData },
      }).stdout
    );
  assert.deepEqual(runPostInv(), {});

  // Attempt an out-of-scope shortcut -> blocked by guard.js and call target is preserved!
  const blockedOut = hookOutput(
    hook('guard.js', root, {
      tool_name: 'Write',
      tool_input: { file_path: 'src/report.mjs', content: 'export const r = 0;\n' },
      cwd: root,
    })
  );
  assert.equal(blockedOut?.permissionDecision, 'deny');

  // Make an in-scope edit
  writeFileSync(join(root, 'src', 'cli.mjs'), "import { build } from './digest.mjs';\nexport const run = () => build() + 1;\n", 'utf8');

  // Narrowed command (`node -e 0 -- subset`) is recorded as partial, NOT verified
  hook('post-tool.js', root, {
    tool_name: 'Bash',
    tool_input: { command: 'node -e 0 -- subset' },
    tool_response: { stdout: '', exit_code: 0 },
    cwd: root,
  });
  let status = JSON.parse(collet(root, ['status', '--json']).stdout);
  assert.equal(status.steps[0].status, 'pending');
  assert.equal(status.partial_runs.length, 1);

  // Run both verification steps via PostToolUse (1 via Claude/Codex, 1 via Antigravity run_command)
  hook('post-tool.js', root, {
    tool_name: 'Bash',
    tool_input: { command: 'node -e 0' },
    tool_response: { stdout: 'ok', exit_code: 0 },
    cwd: root,
  });
  hook(
    'post-tool.js',
    root,
    {
      hookEventName: 'PostToolUse',
      toolCall: { name: 'run_command', args: { CommandLine: 'node -e "process.exit(0)"', Cwd: root } },
      error: '',
      workspacePaths: [root],
    },
    { args: ['antigravity'], cwd: PLUGIN, project: null }
  );

  status = JSON.parse(collet(root, ['status', '--json']).stdout);
  assert.deepEqual(status.steps.map((s) => s.status), ['verified', 'verified']);
  assert.match(collet(root, ['statusline']).stdout.trim(), /^collet t1 · 2\/2 steps \(verified\) · 1 blocked$/);

  // Antigravity PostInvocation emits 0-token user_markdown card, then stays silent on an unchanged read-only turn!
  const card1 = runPostInv();
  assert.equal(card1.injectSteps[0].systemMessage.systemMessage, '');
  assert.match(card1.injectSteps[0].systemMessage.metadata.user_markdown, /Collet · `t1`/);
  assert.match(card1.injectSteps[0].systemMessage.metadata.user_markdown, /1 shortcut\(s\) blocked/);
  assert.deepEqual(runPostInv(), {}, 'unchanged read-only turn must emit no duplicate card');

  // Edit src/cli.mjs again AFTER tests passed -> tree_digest changes -> steps immediately become `stale`!
  writeFileSync(join(root, 'src', 'cli.mjs'), "import { build } from './digest.mjs';\nexport const run = () => build() + 2;\n", 'utf8');
  status = JSON.parse(collet(root, ['status', '--json']).stdout);
  assert.deepEqual(status.steps.map((s) => s.status), ['stale', 'stale']);
  assert.match(collet(root, ['statusline']).stdout.trim(), /^collet t1 · 0\/2 steps \(stale\) · 1 blocked$/);

  // Stop gate blocks premature completion on Claude/Codex, honors stop_hook_active, and does not nag twice on unchanged read-only turn
  const claudeStop1 = JSON.parse(hook('stop.js', root, { hook_event_name: 'Stop', cwd: root }).stdout);
  assert.equal(claudeStop1.decision, 'block');
  assert.match(claudeStop1.reason, /stale/);
  assert.match(claudeStop1.reason, /1 blocked shortcut/);

  // Unchanged tree_digest on next read-only turn -> does not nag a second time
  assert.equal(hook('stop.js', root, { hook_event_name: 'Stop', cwd: root }).stdout, '');

  // TaskCompleted still blocks until `collet close` actually closes the task
  const taskComp = JSON.parse(hook('stop.js', root, { hook_event_name: 'TaskCompleted', cwd: root }).stdout);
  assert.equal(taskComp.decision, 'block');

  // Another edit changes tree_digest -> re-arms Stop gate on Antigravity (`decision: "continue"`), and honors continuationActive!
  writeFileSync(join(root, 'src', 'cli.mjs'), "import { build } from './digest.mjs';\nexport const run = () => build() + 3;\n", 'utf8');
  assert.equal(
    hook('stop.js', root, { hookEventName: 'Stop', continuationActive: true, workspacePaths: [root] }, { args: ['antigravity'], cwd: PLUGIN, project: null }).stdout,
    '{}'
  );
  const agyStop = JSON.parse(
    hook('stop.js', root, { hookEventName: 'Stop', terminationReason: 'NO_TOOL_CALL', workspacePaths: [root] }, { args: ['antigravity'], cwd: PLUGIN, project: null }).stdout
  );
  assert.equal(agyStop.decision, 'continue');
  assert.match(agyStop.reason, /Task t1/);

  // Close the task -> proof receipt records tree_digest, verified steps, and the blocked shortcut with its exact target file!
  const closed = collet(root, ['close', '--left-out', 'none', '--unverified', 'live UI screenshot', '--json']);
  assert.equal(closed.status, 0, closed.stdout + closed.stderr);
  const closedJson = JSON.parse(closed.stdout);
  assert.equal(closedJson.ok, true);
  assert.ok(closedJson.proof.tree_digest);
  assert.deepEqual(closedJson.proof.changed_files, ['src/cli.mjs']);
  assert.equal(closedJson.proof.steps.length, 4); // scope + checks + 2 verify steps
  assert.equal(closedJson.proof.blocked_shortcuts.length, 1);
  assert.equal(closedJson.proof.blocked_shortcuts[0].check, 'scope');
  assert.match(closedJson.proof.blocked_shortcuts[0].call, /src\/report\.mjs/);
  assert.equal(existsSync(join(root, '.collet', 'proof.json')), false, 'transient proof.json folded into ledger entry.proof on close');

  // Antigravity PostInvocation emits closed card once, then stays silent
  const closedCard = runPostInv();
  assert.match(closedCard.injectSteps[0].systemMessage.metadata.user_markdown, /Collet · `t1` closed/);
  assert.deepEqual(runPostInv(), {});
});

test('mounted task.mjs records prior failed closes and prints the proof receipt on passing close', () => {
  const root = project({ ...TREE });
  repo(root);
  mount(root);
  writeFileSync(
    join(root, '.collet', 'config.json'),
    JSON.stringify({ ...JSON.parse(CONFIG), accept: 'node -e "process.exit(1)"' }, null, 2),
    'utf8'
  );

  assert.equal(task(root, ['add', '--title', 'Mounted proof', '--why', 'w', '--scope', 'src/cli.mjs']).status, 0);
  writeFileSync(join(root, 'src', 'cli.mjs'), "import { build } from './digest.mjs';\nexport const run = () => build() + 5;\n", 'utf8');

  // First close fails accept command
  assert.equal(task(root, ['close', '--left-out', 'none', '--unverified', 'none']).status, 1);

  // Fix accept in ledger and close
  const ledgerPath = join(root, '.collet', 'ledger.jsonl');
  writeFileSync(ledgerPath, readFileSync(ledgerPath, 'utf8').replace('process.exit(1)', 'process.exit(0)'), 'utf8');
  const okClose = task(root, ['close', '--left-out', 'none', '--unverified', 'none']);
  assert.equal(okClose.status, 0, okClose.stdout + okClose.stderr);
  assert.match(okClose.stdout, /proof: tree [0-9a-f]{16} · 1 changed file\(s\)/);
  assert.match(okClose.stdout, /prior failed closes: 1/);
});
