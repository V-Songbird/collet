// The three host manifests describe one plugin: the same name, version, description and author,
// and hook commands whose scripts exist. A host reads
// only its own manifest, so nothing else notices when one of them falls behind.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

import { PLUGIN } from './temp-project.js';

const read = (file) => readFileSync(join(PLUGIN, file), 'utf8');
const json = (file) => JSON.parse(read(file));
const MANIFESTS = ['.claude-plugin/plugin.json', '.codex-plugin/plugin.json', 'plugin.json'];

test('the three manifests agree on name, version, description and author', () => {
  const [first, ...rest] = MANIFESTS.map(json);
  assert.match(first.version, /^\d+\.\d+\.\d+(?:-[\w.]+)?$/, `${MANIFESTS[0]} version`);
  for (const [index, manifest] of rest.entries()) {
    for (const field of ['name', 'version', 'description']) {
      assert.equal(manifest[field], first[field], `${MANIFESTS[index + 1]} ${field} differs`);
    }
    assert.equal(manifest.author.name, first.author.name, `${MANIFESTS[index + 1]} author differs`);
    assert.equal(manifest.author.email, first.author.email, `${MANIFESTS[index + 1]} author differs`);
  }
});

// Antigravity reads the root manifest. With the portable schema or a Codex extension in it,
// Codex would stop reading .codex-plugin/plugin.json.
test('the root manifest selects no portable loader', () => {
  const root = json('plugin.json');
  assert.equal(Object.hasOwn(root, '$schema'), false);
  assert.equal(Object.hasOwn(root.extensions ?? {}, 'com.openai'), false);
});

test('every hook command names a script that exists', () => {
  const name = json('plugin.json').name;
  const scripts = [];
  const each = (events, script) => {
    assert.ok(events && Object.keys(events).length, 'a hook file has no events');
    for (const groups of Object.values(events)) {
      for (const group of groups) {
        for (const hook of Array.isArray(group.hooks) ? group.hooks : [group]) scripts.push(script(hook));
      }
    }
  };
  each(json('hooks/hooks.json').hooks, (hook) => hook.args?.[0]?.replace('${CLAUDE_PLUGIN_ROOT}/', ''));
  each(json(json('.codex-plugin/plugin.json').hooks).hooks, (hook) => /^node "\$\{PLUGIN_ROOT\}\/([^"]+)"/.exec(hook.command)?.[1]);
  each(json('hooks.json')[name], (hook) => /^node \.\/(\S+)/.exec(hook.command)?.[1]);
  for (const script of scripts) {
    assert.ok(script && statSync(join(PLUGIN, script)).isFile(), `hook script missing: ${script}`);
  }
});

test('every skill folder holds a SKILL.md', () => {
  const skills = readdirSync(join(PLUGIN, 'skills'), { withFileTypes: true }).filter((entry) => entry.isDirectory());
  assert.ok(skills.length);
  for (const skill of skills) assert.ok(existsSync(join(PLUGIN, 'skills', skill.name, 'SKILL.md')), skill.name);
});

// A host loads the icons its manifest or a skill's openai.yaml names; a missing file shows no icon.
test('every icon a manifest or openai.yaml names exists', () => {
  const named = [];
  const codex = json('.codex-plugin/plugin.json').interface;
  for (const key of ['composerIcon', 'logo', 'logoDark']) named.push(codex[key]);
  named.push(json('plugin.json').logo);
  for (const skill of readdirSync(join(PLUGIN, 'skills'))) {
    const yaml = read(`skills/${skill}/agents/openai.yaml`);
    for (const [, file] of yaml.matchAll(/^\s*icon_(?:small|large): "([^"]+)"/gm)) named.push(`skills/${skill}/${file.replace('./', '')}`);
  }
  assert.equal(named.length, 3 + 1 + 4);
  for (const file of named) assert.ok(statSync(join(PLUGIN, file)).isFile(), `icon missing: ${file}`);
});
