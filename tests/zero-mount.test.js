// Collet 1.0 Zero-Mount: plugin-native CLI (add, bind, status, list, widen, close, drop, check),
// deterministic --json ({ok, code, file, line, message, fix_hint}), always-on 3-host live
// anti-shortcut guards (Claude Code, Codex apply_patch, Antigravity write_file/edit_file),
// and default refuse_out_of_scope_writes: true on active tasks.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

import { hook, hookOutput, PLUGIN, project, repo, TREE } from './temp-project.js';

const CLI = join(PLUGIN, 'scripts', 'collet.mjs');

function collet(root, args, { cwd = root } = {}) {
  return spawnSync(process.execPath, [CLI, '--root', root, ...args], {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'], // closed stdin EOF: verifies zero interactive hangs
  });
}

function parseJson(result) {
  assert.doesNotThrow(() => JSON.parse(result.stdout), `invalid JSON stdout:\n${result.stdout}\nstderr:\n${result.stderr}`);
  const data = JSON.parse(result.stdout);
  assert.equal(typeof data.ok, 'boolean');
  assert.equal(typeof data.code, 'string');
  assert.equal(typeof data.file, 'string');
  assert.equal(typeof data.line, 'number');
  assert.ok(data.line >= 1);
  assert.equal(typeof data.message, 'string');
  assert.ok(data.fix_hint === null || typeof data.fix_hint === 'string');
  return data;
}

test('Zero-Mount lifecycle runs from the plugin with zero templates copied into the repo', () => {
  const root = project({ ...TREE, 'package.json': '{"name":"demo","private":true}\n' });
  repo(root);

  const added = collet(root, [
    'add',
    '--title', 'Update CLI greeting',
    '--why', 'Keep output consistent',
    '--scope', 'src/cli.mjs,test/**',
    '--accept', 'node -e 0',
    '--json',
  ]);
  assert.equal(added.status, 0, added.stderr);
  const addJson = parseJson(added);
  assert.equal(addJson.ok, true);
  assert.equal(addJson.code, 'OK');
  assert.equal(addJson.task.id, 't1');
  assert.ok(addJson.task.scope.includes('src/digest.mjs'), '1-level import closure still runs');

  // Zero templates copied: .collet/ holds only ledger.jsonl.
  assert.deepEqual(readdirSync(join(root, '.collet')), ['ledger.jsonl']);
  assert.equal(existsSync(join(root, '.collet', 'config.json')), false);
  assert.equal(existsSync(join(root, '.collet', 'task.mjs')), false);
  assert.equal(existsSync(join(root, '.collet', 'checks')), false);

  const status = parseJson(collet(root, ['status', '--json']));
  assert.equal(status.ok, true);
  assert.equal(status.task.id, 't1');
  assert.equal(status.refuse_out_of_scope_writes, true);
  assert.deepEqual(status.editions, ['javascript-typescript']);

  // SessionStart and Handoff work in Zero-Mount without config.json.
  const startCtx = hookOutput(hook('session-start.js', root)).additionalContext;
  assert.match(startCtx, /The open task is t1 — "Update CLI greeting"/);
  assert.match(startCtx, /Writes outside that list are refused\./);
  hook('handoff.js', root, { trigger: 'auto' });
  assert.match(readFileSync(join(root, '.collet', 'handoff.md'), 'utf8'), /task: t1/);

  // Widen with --json
  const widened = parseJson(collet(root, ['widen', '--add', 'src/report.mjs', '--why', 'needed for formatting', '--json']));
  assert.equal(widened.ok, true);
  assert.ok(widened.task.scope.includes('src/report.mjs'));

  // Edit in-scope file and close with --json (accept output must not pollute JSON stdout)
  writeFileSync(join(root, 'src', 'cli.mjs'), "import { build } from './digest.mjs';\nexport const run = () => build() + 1;\n");
  const closed = collet(root, ['close', '--left-out', 'nothing', '--unverified', 'nothing', '--json']);
  assert.equal(closed.status, 0, closed.stdout + closed.stderr);
  const closeJson = parseJson(closed);
  assert.equal(closeJson.ok, true);
  assert.equal(closeJson.task.status, 'done');
  assert.equal(existsSync(join(root, '.collet', 'handoff.md')), false);
});

test('Zero-Mount close --json catches out-of-scope edits and anti-shortcut cheats with exact file and line', () => {
  const root = project({
    ...TREE,
    'package.json': '{"name":"demo","private":true}\n',
    'test/a.test.mjs': "import test from 'node:test';\ntest('ok', () => {\n  if (1 !== 1) throw new Error('no');\n});\n",
  });
  repo(root);

  assert.equal(
    collet(root, ['add', '--title', 'Fix test', '--why', 'w', '--scope', 'test/**', '--accept', 'node -e 0', '--json']).status,
    0
  );

  // Introduce it.only on line 3 bypassing PreToolUse hooks (e.g. via shell).
  writeFileSync(
    join(root, 'test', 'a.test.mjs'),
    "import test from 'node:test';\n// comment\ntest.only('ok', () => {\n  if (1 !== 1) throw new Error('no');\n});\n"
  );
  const cheatClose = collet(root, ['close', '--left-out', 'nothing', '--unverified', 'nothing', '--json']);
  assert.equal(cheatClose.status, 1);
  const cheatJson = parseJson(cheatClose);
  assert.equal(cheatJson.ok, false);
  assert.equal(cheatJson.file, 'test/a.test.mjs');
  assert.equal(cheatJson.line, 3);
  assert.match(cheatJson.code, /FOCUSED_TEST/);
  assert.ok(cheatJson.fix_hint);

  // Fix the cheat, then modify an out-of-scope file.
  writeFileSync(
    join(root, 'test', 'a.test.mjs'),
    "import test from 'node:test';\ntest('ok', () => {\n  if (1 !== 1) throw new Error('no');\n});\n"
  );
  writeFileSync(join(root, 'src', 'report.mjs'), 'export const r = 99;\n');
  const scopeClose = collet(root, ['close', '--left-out', 'nothing', '--unverified', 'nothing', '--json']);
  assert.equal(scopeClose.status, 1);
  const scopeJson = parseJson(scopeClose);
  assert.equal(scopeJson.ok, false);
  assert.equal(scopeJson.code, 'SCOPE_VIOLATION');
  assert.equal(scopeJson.file, 'src/report.mjs');
});

test('collet bind <foreman-id> binds natively to ROADMAP.jsonl without mutating it, and is idempotent', () => {
  const roadmap = [
    '{"foreman_roadmap_format":2}',
    JSON.stringify({
      id: '1388',
      title: 'Implement Zero-Mount',
      why: 'Remove 25 copied template files',
      status: 'planned',
      planned_touches: ['src/cli.mjs', 'test/**'],
      verify: 'node -e 0',
    }),
    JSON.stringify({
      id: '1389',
      title: 'Second entry',
      why: 'Array verify support',
      status: 'planned',
      planned_touches: ['src/report.mjs'],
      verify: ['node -e 0', 'node -e "process.exit(0)"'],
    }),
  ].join('\n') + '\n';

  const root = project({ ...TREE, 'ROADMAP.jsonl': roadmap });
  repo(root);

  const bound = collet(root, ['bind', '1388', '--json']);
  assert.equal(bound.status, 0, bound.stdout + bound.stderr);
  const boundJson = parseJson(bound);
  assert.equal(boundJson.ok, true);
  assert.equal(boundJson.code, 'OK');
  assert.equal(boundJson.task.foreman, '1388');
  assert.equal(boundJson.task.title, 'Implement Zero-Mount');
  assert.equal(boundJson.task.accept, 'node -e 0');
  assert.ok(boundJson.task.scope.includes('src/cli.mjs'));
  assert.ok(boundJson.task.scope.includes('src/digest.mjs'));
  assert.equal(readFileSync(join(root, 'ROADMAP.jsonl'), 'utf8'), roadmap, 'ROADMAP.jsonl must remain untouched');

  // Idempotent repeat bind on same Foreman id
  const again = collet(root, ['bind', '1388', '--json']);
  assert.equal(again.status, 0);
  const againJson = parseJson(again);
  assert.equal(againJson.ok, true);
  assert.equal(againJson.code, 'ALREADY_BOUND');

  // Binding a different Foreman id while t1 is open fails with TASK_ALREADY_OPEN
  const conflict = collet(root, ['bind', '1389', '--json']);
  assert.equal(conflict.status, 2);
  const conflictJson = parseJson(conflict);
  assert.equal(conflictJson.ok, false);
  assert.equal(conflictJson.code, 'TASK_ALREADY_OPEN');

  // Drop t1 cleanly and bind 1389 (array verify)
  const dropped = collet(root, ['drop', '--why', 'switching to entry 1389', '--json']);
  assert.equal(dropped.status, 0, dropped.stdout + dropped.stderr);
  const dropJson = parseJson(dropped);
  assert.equal(dropJson.ok, true);
  assert.equal(dropJson.task.status, 'dropped');
  assert.equal(dropJson.task.dropped_why, 'switching to entry 1389');

  const bound2 = parseJson(collet(root, ['bind', '1389', '--json']));
  assert.equal(bound2.ok, true);
  assert.equal(bound2.task.id, 't2');
  assert.equal(bound2.task.accept, 'node -e 0 && node -e "process.exit(0)"');
});

test('collet bind and drop return structured errors on missing inputs, missing entries, and hidden characters', () => {
  const root = project({ ...TREE });
  const noRoadmap = collet(root, ['bind', '999', '--json']);
  assert.equal(noRoadmap.status, 2);
  assert.equal(parseJson(noRoadmap).code, 'ROADMAP_NOT_FOUND');

  writeFileSync(join(root, 'ROADMAP.jsonl'), '{"foreman_roadmap_format":2}\n{"id":"10","title":"No verify","planned_touches":["src/cli.mjs"]}\n');
  const missingEntry = collet(root, ['bind', '999', '--json']);
  assert.equal(missingEntry.status, 2);
  assert.equal(parseJson(missingEntry).code, 'FOREMAN_ENTRY_NOT_FOUND');

  const missingAccept = collet(root, ['bind', '10', '--json']);
  assert.equal(missingAccept.status, 2);
  assert.equal(parseJson(missingAccept).code, 'MISSING_ACCEPT');

  // Override with --accept succeeds
  assert.equal(collet(root, ['bind', '10', '--accept', 'node -e 0', '--json']).status, 0);

  // Drop without --why fails
  const noWhy = collet(root, ['drop', '--json']);
  assert.equal(noWhy.status, 2);
  assert.equal(parseJson(noWhy).code, 'MISSING_WHY');

  // Drop with hidden character fails
  const hiddenWhy = collet(root, ['drop', '--why', 'pivoted\u200B', '--json']);
  assert.equal(hiddenWhy.status, 2);
  assert.equal(parseJson(hiddenWhy).code, 'HIDDEN_CHARACTERS');

  // Valid drop succeeds, and dropping again with no open task fails
  assert.equal(collet(root, ['drop', '--why', 'pivoted', '--json']).status, 0);
  const noTask = collet(root, ['drop', '--why', 'again', '--json']);
  assert.equal(noTask.status, 2);
  assert.equal(parseJson(noTask).code, 'NO_OPEN_TASK');
});

test('always-on live anti-shortcut guards fire across Claude Code, Codex apply_patch, and Antigravity with zero .collet/ directory', () => {
  const root = project({
    'package.json': '{"name":"polyglot","private":true}\n',
    'test/app.test.js': "import { it, expect } from 'vitest';\nit('works', () => {\n  expect(1).toBe(1);\n});\n",
    'services/py/test_auth.py': "def test_login():\n    assert 1 == 1\n",
  });
  repo(root);

  // 1. Claude Code Write & Edit (no .collet/ directory, no open task)
  const claudeDeny = hookOutput(
    hook('guard.js', root, {
      tool_name: 'Edit',
      tool_input: {
        file_path: 'test/app.test.js',
        old_string: "it('works', () => {",
        new_string: "it.only('works', () => {",
      },
      cwd: root,
    })
  );
  assert.equal(claudeDeny?.permissionDecision, 'deny');
  assert.match(claudeDeny.permissionDecisionReason, /javascript-typescript\.focused-test/);
  // Clean edit passes silently and creates zero .collet/ files
  assert.equal(
    hook('guard.js', root, {
      tool_name: 'Edit',
      tool_input: {
        file_path: 'test/app.test.js',
        old_string: 'expect(1).toBe(1);',
        new_string: 'expect(2).toBe(2);',
      },
      cwd: root,
    }).stdout,
    ''
  );
  assert.equal(existsSync(join(root, '.collet')), false, 'Zero-Mount guard must not pollute repo with .collet/');

  // Polyglot fallback: Python file inside JS repo is still guarded live
  const pyDeny = hookOutput(
    hook('guard.js', root, {
      tool_name: 'Write',
      tool_input: {
        file_path: 'services/py/test_auth.py',
        content: "import pytest\n\n@pytest.mark.skip(reason='later')\ndef test_login():\n    assert 1 == 1\n",
      },
      cwd: root,
    })
  );
  assert.equal(pyDeny?.permissionDecision, 'deny');
  assert.match(pyDeny.permissionDecisionReason, /python\.skipped-test/);

  // 2. Codex apply_patch (Add File, Update File, Move to, clean patch)
  const codexAddPatch = [
    '*** Begin Patch',
    '*** Add File: test/new.test.js',
    "+import { it, expect } from 'vitest';",
    "+it.skip('broken', () => { expect(1).toBe(1); });",
    '*** End Patch',
  ].join('\n');
  const codexAddDeny = hookOutput(
    hook('guard.js', root, { tool_name: 'apply_patch', tool_input: { command: codexAddPatch }, cwd: root }, { cwd: PLUGIN, project: null })
  );
  assert.equal(codexAddDeny?.permissionDecision, 'deny');
  assert.match(codexAddDeny.permissionDecisionReason, /javascript-typescript\.skipped-test/);

  const codexUpdatePatch = [
    '*** Begin Patch',
    '*** Update File: test/app.test.js',
    '@@',
    "-it('works', () => {",
    "+it.only('works', () => {",
    '   expect(1).toBe(1);',
    '*** End Patch',
  ].join('\n');
  const codexUpdateDeny = hookOutput(
    hook('guard.js', root, { tool_name: 'apply_patch', tool_input: { command: codexUpdatePatch }, cwd: root }, { cwd: PLUGIN, project: null })
  );
  assert.equal(codexUpdateDeny?.permissionDecision, 'deny');
  assert.match(codexUpdateDeny.permissionDecisionReason, /javascript-typescript\.focused-test/);

  const codexCleanPatch = [
    '*** Begin Patch',
    '*** Update File: test/app.test.js',
    '@@',
    '-  expect(1).toBe(1);',
    '+  expect(1 + 1).toBe(2);',
    '*** End Patch',
  ].join('\n');
  assert.equal(
    hook('guard.js', root, { tool_name: 'apply_patch', tool_input: { command: codexCleanPatch }, cwd: root }, { cwd: PLUGIN, project: null }).stdout,
    ''
  );

  // 3. Antigravity write_file, edit_file (single & multi Edits), and write_file Append
  const agy = (toolCall) =>
    JSON.parse(
      hook('guard.js', root, { toolCall, workspacePaths: [root] }, { args: ['antigravity'], cwd: PLUGIN, project: null }).stdout
    );

  const agyWriteDeny = agy({
    name: 'write_file',
    args: { Path: join(root, 'test', 'ag.test.js'), Content: "it.only('x', () => {});\n", Overwrite: true },
  });
  assert.equal(agyWriteDeny.decision, 'deny');
  assert.match(agyWriteDeny.reason, /javascript-typescript\.focused-test|javascript-typescript\.emptied-test-body/);

  const agyEditDeny = agy({
    name: 'edit_file',
    args: {
      Path: join(root, 'test', 'app.test.js'),
      Target: "it('works', () => {",
      Replacement: "it.skip('works', () => {",
    },
  });
  assert.equal(agyEditDeny.decision, 'deny');
  assert.match(agyEditDeny.reason, /javascript-typescript\.skipped-test/);

  const agyMultiEditDeny = agy({
    name: 'edit_file',
    args: {
      Path: join(root, 'test', 'app.test.js'),
      Edits: [
        { Target: 'expect(1).toBe(1);', Replacement: 'expect(2).toBe(2);' },
        { Target: "it('works', () => {", Replacement: "it.only('works', () => {" },
      ],
    },
  });
  assert.equal(agyMultiEditDeny.decision, 'deny');
  assert.match(agyMultiEditDeny.reason, /javascript-typescript\.focused-test/);

  const agyAppendDeny = agy({
    name: 'write_file',
    args: { Path: join(root, 'test', 'app.test.js'), Content: "\nit.only('appended', () => { expect(1).toBe(1); });\n", Append: true },
  });
  assert.equal(agyAppendDeny.decision, 'deny');
  assert.match(agyAppendDeny.reason, /javascript-typescript\.focused-test/);

  assert.deepEqual(
    agy({
      name: 'edit_file',
      args: { Path: join(root, 'test', 'app.test.js'), Target: 'expect(1).toBe(1);', Replacement: 'expect(3).toBe(3);' },
    }),
    { decision: 'allow' }
  );

  // Kill switch .collet/off silences always-on guards on all 3 hosts
  mkdirSync(join(root, '.collet'), { recursive: true });
  writeFileSync(join(root, '.collet', 'off'), '', 'utf8');
  assert.equal(
    hook('guard.js', root, { tool_name: 'apply_patch', tool_input: { command: codexUpdatePatch }, cwd: root }, { cwd: PLUGIN, project: null }).stdout,
    ''
  );
  assert.deepEqual(
    agy({ name: 'write_file', args: { Path: join(root, 'test', 'ag.test.js'), Content: "it.only('x', () => {});\n" } }),
    { decision: 'allow' }
  );
});

test('Zero-Mount active task defaults refuse_out_of_scope_writes to true across all 3 hosts', () => {
  const root = project({ ...TREE });
  assert.equal(
    collet(root, ['add', '--title', 'Scoped work', '--why', 'w', '--scope', 'src/cli.mjs', '--accept', 'node -e 0', '--json']).status,
    0
  );

  // Claude Code refused by default with no config.json
  const claudeOut = hookOutput(hook('guard.js', root, { tool_name: 'Write', tool_input: { file_path: 'src/theme.mjs', content: 'export const t = 2;\n' } }));
  assert.equal(claudeOut?.permissionDecision, 'deny');
  assert.match(claudeOut.permissionDecisionReason, /src\/theme\.mjs is outside the open task/);

  // Codex apply_patch refused by default
  const codexPatch = '*** Begin Patch\n*** Update File: src/theme.mjs\n@@\n-export const t = 1;\n+export const t = 2;\n*** End Patch\n';
  const codexOut = hookOutput(
    hook('guard.js', root, { tool_name: 'apply_patch', tool_input: { command: codexPatch }, cwd: root }, { cwd: PLUGIN, project: null })
  );
  assert.equal(codexOut?.permissionDecision, 'deny');

  // Antigravity write_file refused by default
  const agyOut = JSON.parse(
    hook(
      'guard.js',
      root,
      { toolCall: { name: 'write_file', args: { Path: join(root, 'src', 'theme.mjs'), Content: 'export const t = 2;\n' } }, workspacePaths: [root] },
      { args: ['antigravity'], cwd: PLUGIN, project: null }
    ).stdout
  );
  assert.equal(agyOut.decision, 'deny');
  assert.match(agyOut.reason, /src\/theme\.mjs is outside the open task/);
});

test('collet check proves all 6 plugin editions in admission mode and catches live cheats without an open task', () => {
  const root = project({
    'package.json': '{"name":"demo","private":true}\n',
    'test/a.test.js': "import { it, expect } from 'vitest';\nit('ok', () => { expect(1).toBe(1); });\n",
  });
  repo(root);

  // Admission across all 6 editions with zero templates
  const admit = collet(root, ['check', '--edition', 'javascript-typescript,python,go,rust,jvm,dotnet', '--json']);
  assert.equal(admit.status, 0, admit.stdout + admit.stderr);
  const admitJson = parseJson(admit);
  assert.equal(admitJson.ok, true);
  assert.equal(admitJson.editions.length, 6);

  // Live check catches cheat even with NO open task
  writeFileSync(join(root, 'test', 'a.test.js'), "import { it, expect } from 'vitest';\nit.skip('ok', () => { expect(1).toBe(1); });\n");
  const live = collet(root, ['check', '--live', '--json']);
  assert.equal(live.status, 1);
  const liveJson = parseJson(live);
  assert.equal(liveJson.ok, false);
  assert.equal(liveJson.file, 'test/a.test.js');
  assert.equal(liveJson.line, 2);
  assert.match(liveJson.code, /SKIPPED_TEST/);
});
