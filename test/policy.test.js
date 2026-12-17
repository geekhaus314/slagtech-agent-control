import test from 'node:test';
import assert from 'node:assert/strict';
import * as publicApi from '../src/index.js';
import {
  ACTION_TYPES,
  APPROVAL_REQUIRED_ACTIONS,
  createTaskPolicy,
  evaluateTaskPolicy,
  resolveTaskPolicy,
  TASK_POLICY_PRESETS,
} from '../src/core/policy.js';

test('the public package API exports task policy helpers', () => {
  for (const name of ['TASK_POLICY_PRESETS', 'APPROVAL_REQUIRED_ACTIONS', 'createTaskPolicy', 'resolveTaskPolicy', 'evaluateTaskPolicy']) {
    assert.ok(name in publicApi, `missing export: ${name}`);
  }
});

test('the three presets keep ambiguity, creativity, evidence, and autonomy independent', () => {
  assert.equal(TASK_POLICY_PRESETS.precision.ambiguityTolerance, 'low');
  assert.equal(TASK_POLICY_PRESETS.guided.ambiguityTolerance, 'medium');
  assert.equal(TASK_POLICY_PRESETS.exploratory.ambiguityTolerance, 'high');
  assert.equal(TASK_POLICY_PRESETS.exploratory.creativity, 'high');
  assert.equal(TASK_POLICY_PRESETS.exploratory.evidenceRequirement, 'none');
  assert.equal(TASK_POLICY_PRESETS.exploratory.labelHypotheses, true);
});

test('createTaskPolicy rejects unknown presets and invalid dimensions', () => {
  assert.throws(() => createTaskPolicy({ preset: 'magic' }), /Unknown task policy preset/);
  assert.throws(() => createTaskPolicy({ preset: 'guided', ambiguityTolerance: 'extreme' }), /ambiguityTolerance/);
  assert.throws(() => createTaskPolicy({ preset: 'guided', autonomy: 'unbounded' }), /autonomy/);
  assert.ok(ACTION_TYPES.includes('external_communication'));
});

test('creative exploration can remain open-ended without implying factual certainty', () => {
  const result = evaluateTaskPolicy(
    { preset: 'exploratory' },
    { impact: 'low', action: 'internal_analysis', verificationPassed: true },
  );
  assert.equal(result.allowed, true);
  assert.equal(result.uncertainty, 'Label assumptions, hypotheses, and unknowns explicitly.');
});

test('high-impact work cannot use a low-evidence or autonomous policy', () => {
  const result = evaluateTaskPolicy(
    { preset: 'exploratory', autonomy: 'autonomous' },
    { impact: 'high', action: 'internal_analysis' },
  );
  assert.equal(result.allowed, false);
  assert.ok(result.blockers.some((item) => item.includes('evidence-backed')));
  assert.ok(result.blockers.some((item) => item.includes('cannot execute autonomously')));
});

test('unknown action names fail closed instead of bypassing approval rules', () => {
  assert.throws(() => evaluateTaskPolicy({ preset: 'guided' }, { impact: 'medium', action: 'send_email' }), /Invalid task policy action/);
});

test('external and consequential actions require explicit human approval', () => {
  for (const action of APPROVAL_REQUIRED_ACTIONS) {
    const result = evaluateTaskPolicy(
      { preset: 'guided', evidenceRequirement: 'supporting' },
      { impact: 'medium', action, verificationPassed: true },
    );
    assert.equal(result.allowed, false, action);
    assert.ok(result.requirements.includes('human_approval'));
  }
});

test('critical work requires evidence, independent verification, and approval where applicable', () => {
  const policy = {
    preset: 'precision',
    evidenceRequirement: 'multi_source',
    verification: 'independent',
    autonomy: 'execute_approved',
  };
  const blocked = evaluateTaskPolicy(policy, {
    impact: 'critical',
    action: 'production_change',
    evidenceCount: 1,
    verificationPassed: false,
    approvalGranted: false,
  });
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.blockers.some((item) => item.includes('two independent evidence')));
  assert.ok(blocked.blockers.some((item) => item.includes('verification')));
  assert.ok(blocked.blockers.some((item) => item.includes('Human approval')));

  const allowed = evaluateTaskPolicy(policy, {
    impact: 'critical',
    action: 'production_change',
    evidenceCount: 2,
    verificationPassed: true,
    approvalGranted: true,
  });
  assert.equal(allowed.allowed, true);
});

test('resolveTaskPolicy applies task-specific overrides without coupling other dimensions', () => {
  const policy = resolveTaskPolicy({
    default: 'guided',
    overrides: {
      discovery: { preset: 'exploratory', verification: 'standard' },
      production: { preset: 'precision', autonomy: 'execute_approved' },
    },
  }, 'discovery');
  assert.equal(policy.ambiguityTolerance, 'high');
  assert.equal(policy.creativity, 'high');
  assert.equal(policy.verification, 'standard');

  const production = resolveTaskPolicy({
    default: 'guided',
    overrides: { production: { preset: 'precision', autonomy: 'execute_approved' } },
  }, 'production');
  assert.equal(production.ambiguityTolerance, 'low');
  assert.equal(production.autonomy, 'execute_approved');
});

test('preparation-only policies cannot execute external actions even after approval', () => {
  const result = evaluateTaskPolicy(
    { preset: 'precision', autonomy: 'prepare' },
    { impact: 'medium', action: 'external_communication', evidenceCount: 1, verificationPassed: true, approvalGranted: true },
  );
  assert.equal(result.allowed, false);
  assert.ok(result.blockers.some((item) => item.includes('permits preparation only')));
});

test('the MCP policy tool uses project task overrides and returns an auditable decision', async () => {
  const { callTool } = await import('../src/mcp/server.js');
  const fs = await import('node:fs/promises');
  const os = await import('node:os');
  const path = await import('node:path');
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'slag-policy-mcp-'));
  try {
    await fs.writeFile(path.join(root, 'slag.config.json'), JSON.stringify({
      taskPolicies: {
        default: 'guided',
        overrides: {
          discovery: { preset: 'exploratory' },
          outreach_send: { preset: 'precision', autonomy: 'execute_approved' },
        },
      },
    }));
    const result = JSON.parse(await callTool('slag_policy_evaluate', {
      taskType: 'outreach_send',
      impact: 'medium',
      action: 'external_communication',
      evidenceCount: 1,
      verificationPassed: true,
      approvalGranted: false,
    }, root));
    assert.equal(result.allowed, false);
    assert.equal(result.policy.ambiguityTolerance, 'low');
    assert.equal(result.policy.source, 'override');
    assert.equal(result.policy.taskType, 'outreach_send');
    assert.ok(result.requirements.includes('human_approval'));
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('impact must be explicit rather than silently defaulting to medium', () => {
  assert.throws(() => evaluateTaskPolicy({ preset: 'guided' }, { action: 'internal_analysis' }), /impact/);
});

test('task policy resolution records whether a task used an explicit override or the default', () => {
  const mapped = resolveTaskPolicy({ default: 'guided', overrides: { discovery: { preset: 'exploratory' } } }, 'discovery');
  const fallback = resolveTaskPolicy({ default: 'guided', overrides: { discovery: { preset: 'exploratory' } } }, 'unknown_task');
  assert.equal(mapped.source, 'override');
  assert.equal(fallback.source, 'default');
  assert.equal(fallback.taskType, 'unknown_task');
});
