import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  auditProject,
  collectFiles,
  defaultConfig,
  loadConfig,
  loadEvidence,
  readPackageJson,
  RULES,
  ruleCatalog,
  runVerify,
} from '../src/index.js';
import {
  mergeConfig,
  normalizeConfig,
  stripJsonComments,
  STRICTNESS_PRESETS,
} from '../src/core/config.js';

test('public ESM entry point exposes the documented core API', () => {
  for (const name of ['auditProject', 'loadConfig', 'defaultConfig', 'collectFiles', 'RULES', 'ruleCatalog', 'runVerify', 'loadEvidence', 'readPackageJson']) {
    assert.ok(name in awaitlessApi(), `missing export: ${name}`);
  }
});

function awaitlessApi() {
  return {
    auditProject, loadConfig, defaultConfig, collectFiles,
    RULES, ruleCatalog, runVerify, loadEvidence, readPackageJson,
  };
}

test('default config has safe, usable project defaults', () => {
  const config = defaultConfig();
  assert.equal(config.version, 1);
  assert.equal(config.strictness, 'standard');
  assert.equal(config.mode, 'auto');
  assert.ok(config.ignore.includes('node_modules/**'));
  assert.equal(config.verification.requireEvidence, true);
  assert.deepEqual(Object.keys(STRICTNESS_PRESETS), ['relaxed', 'standard', 'strict']);
});

test('mergeConfig recursively merges objects and replaces arrays', () => {
  const result = mergeConfig(
    { rules: { a: 'warn', b: 'error' }, ignore: ['dist/**'], verification: { timeoutMs: 1000 } },
    { rules: { a: 'off' }, ignore: ['coverage/**'], verification: { requireEvidence: false } },
  );
  assert.deepEqual(result.rules, { a: 'off', b: 'error' });
  assert.deepEqual(result.ignore, ['coverage/**']);
  assert.deepEqual(result.verification, { timeoutMs: 1000, requireEvidence: false });
});

test('JSONC comment stripping preserves comment-like text inside strings', () => {
  const parsed = JSON.parse(stripJsonComments('{\n  // comment\n  "url": "https://example.test/a/*b*/",\n  "enabled": true,\n}'));
  assert.equal(parsed.url, 'https://example.test/a/*b*/');
  assert.equal(parsed.enabled, true);
});

test('normalizeConfig removes malformed capabilities and normalizes valid entries', () => {
  const warnings = [];
  const config = normalizeConfig({ ...defaultConfig(), capabilities: [null, { description: 'missing id' }, { id: 'checkout' }] }, warnings);
  assert.equal(config.capabilities.length, 1);
  assert.deepEqual(config.capabilities[0].evidence, []);
  assert.equal(config.capabilities[0].required, true);
  assert.equal(warnings.length, 2);
});

test('loadConfig discovers a project config and merges defaults', async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'slag-config-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  await fs.writeFile(path.join(root, 'slag.config.json'), JSON.stringify({
    strictness: 'strict',
    commands: { build: 'npm run build' },
    ignore: ['legacy/**'],
  }));
  const loaded = await loadConfig(root);
  assert.equal(loaded.root, root);
  assert.equal(loaded.source, path.join(root, 'slag.config.json'));
  assert.equal(loaded.config.strictness, 'strict');
  assert.equal(loaded.config.commands.build, 'npm run build');
  assert.ok(loaded.config.ignore.includes('legacy/**'));
  assert.ok(loaded.config.ignore.includes('node_modules/**'));
});

test('auditProject returns a structured report for an empty project', async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'slag-audit-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  await fs.writeFile(path.join(root, 'slag.config.json'), JSON.stringify({
    version: 1,
    strictness: 'standard',
    mode: 'prototype',
    factsFile: false,
    include: ['**/*'],
    ignore: [],
    commands: {},
    capabilities: [],
    limits: {},
    verification: { requireEvidence: false, allowNoCommands: true, requiredCommands: [] },
  }));
  const report = await auditProject({ cwd: root });
  assert.equal(report.tool, 'slag');
  assert.equal(report.status, 'pass');
  assert.equal(typeof report.score, 'number');
  assert.ok(Array.isArray(report.findings));
});
