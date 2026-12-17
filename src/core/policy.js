const LEVELS = ['low', 'medium', 'high'];
const EVIDENCE_LEVELS = ['none', 'supporting', 'required', 'multi_source'];
const VERIFICATION_LEVELS = ['none', 'standard', 'independent'];
const AUTONOMY_LEVELS = ['suggest', 'prepare', 'execute_approved', 'autonomous'];
const IMPACT_LEVELS = ['low', 'medium', 'high', 'critical'];
export const ACTION_TYPES = ['internal_analysis', 'draft', 'production_change', 'external_communication', 'financial_commitment', 'destructive_action', 'credential_change', 'permission_change'];

export const TASK_POLICY_PRESETS = Object.freeze({
  precision: Object.freeze({
    label: 'Precision',
    description: 'Use for security, data integrity, infrastructure, and other correctness-sensitive work.',
    ambiguityTolerance: 'low',
    creativity: 'low',
    evidenceRequirement: 'required',
    verification: 'independent',
    autonomy: 'prepare',
    labelHypotheses: true,
  }),
  guided: Object.freeze({
    label: 'Guided judgment',
    description: 'Use when interpretation helps but material conclusions must be evidence-backed.',
    ambiguityTolerance: 'medium',
    creativity: 'medium',
    evidenceRequirement: 'supporting',
    verification: 'standard',
    autonomy: 'prepare',
    labelHypotheses: true,
  }),
  exploratory: Object.freeze({
    label: 'Creative exploration',
    description: 'Use for ideation and discovery; preserve alternatives and label unverified assumptions.',
    ambiguityTolerance: 'high',
    creativity: 'high',
    evidenceRequirement: 'none',
    verification: 'standard',
    autonomy: 'suggest',
    labelHypotheses: true,
  }),
});

export const APPROVAL_REQUIRED_ACTIONS = Object.freeze([
  'production_change',
  'external_communication',
  'financial_commitment',
  'destructive_action',
  'credential_change',
  'permission_change',
]);

const EVIDENCE_RANK = Object.freeze({ none: 0, supporting: 1, required: 2, multi_source: 3 });
const VERIFICATION_RANK = Object.freeze({ none: 0, standard: 1, independent: 2 });
const AUTONOMY_RANK = Object.freeze({ suggest: 0, prepare: 1, execute_approved: 2, autonomous: 3 });

function requireChoice(value, choices, field) {
  if (!choices.includes(value)) {
    throw new TypeError(`Invalid task policy ${field}: expected one of ${choices.join(', ')}.`);
  }
}

export function createTaskPolicy(input = {}) {
  const presetName = input.preset ?? 'guided';
  const preset = TASK_POLICY_PRESETS[presetName];
  if (!preset) {
    throw new TypeError(`Unknown task policy preset "${presetName}".`);
  }

  const policy = {
    preset: presetName,
    ambiguityTolerance: input.ambiguityTolerance ?? preset.ambiguityTolerance,
    creativity: input.creativity ?? preset.creativity,
    evidenceRequirement: input.evidenceRequirement ?? preset.evidenceRequirement,
    verification: input.verification ?? preset.verification,
    autonomy: input.autonomy ?? preset.autonomy,
    labelHypotheses: input.labelHypotheses ?? true,
  };

  requireChoice(policy.ambiguityTolerance, LEVELS, 'ambiguityTolerance');
  requireChoice(policy.creativity, LEVELS, 'creativity');
  requireChoice(policy.evidenceRequirement, EVIDENCE_LEVELS, 'evidenceRequirement');
  requireChoice(policy.verification, VERIFICATION_LEVELS, 'verification');
  requireChoice(policy.autonomy, AUTONOMY_LEVELS, 'autonomy');
  if (typeof policy.labelHypotheses !== 'boolean') {
    throw new TypeError('Invalid task policy labelHypotheses: expected a boolean.');
  }
  return Object.freeze(policy);
}

/**
 * Evaluate whether a task may proceed under a policy.
 * This is a guardrail decision, not a model confidence score.
 */
export function evaluateTaskPolicy(inputPolicy, context = {}) {
  const normalized = createTaskPolicy(inputPolicy);
  const policy = Object.freeze({
    ...normalized,
    ...(typeof inputPolicy?.taskType === 'string' ? { taskType: inputPolicy.taskType } : {}),
    ...(typeof inputPolicy?.source === 'string' ? { source: inputPolicy.source } : {}),
  });
  const impact = context.impact;
  requireChoice(impact, IMPACT_LEVELS, 'impact');

  const action = context.action ?? 'internal_analysis';
  const evidenceCount = Number.isInteger(context.evidenceCount) && context.evidenceCount >= 0
    ? context.evidenceCount
    : 0;
  requireChoice(action, ACTION_TYPES, 'action');
  const approvalRequired = APPROVAL_REQUIRED_ACTIONS.includes(action);
  const blockers = [];
  const requirements = [];

  if (impact === 'high' || impact === 'critical') {
    if (EVIDENCE_RANK[policy.evidenceRequirement] < EVIDENCE_RANK.required) {
      blockers.push('High-impact work requires at least one evidence-backed basis.');
    }
    if (VERIFICATION_RANK[policy.verification] < VERIFICATION_RANK.standard) {
      blockers.push('High-impact work requires verification.');
    }
    if (AUTONOMY_RANK[policy.autonomy] > AUTONOMY_RANK.execute_approved) {
      blockers.push('High-impact work cannot execute autonomously; require explicit approval for execution.');
    }
  }
  if (impact === 'critical' && policy.verification !== 'independent') {
    blockers.push('Critical-impact work requires independent verification.');
  }

  if (EVIDENCE_RANK[policy.evidenceRequirement] >= EVIDENCE_RANK.required) {
    requirements.push('evidence');
    if (evidenceCount < 1) blockers.push('Evidence is required before this task can proceed.');
  }
  if (policy.evidenceRequirement === 'multi_source' && evidenceCount < 2) {
    blockers.push('At least two independent evidence items are required.');
  }
  if (policy.verification !== 'none') {
    requirements.push(policy.verification === 'independent' ? 'independent_verification' : 'verification');
    if (context.verificationPassed !== true) blockers.push('Required verification has not passed.');
  }
  if (approvalRequired) {
    requirements.push('human_approval');
    if (AUTONOMY_RANK[policy.autonomy] < AUTONOMY_RANK.execute_approved) {
      blockers.push('This policy permits preparation only; it does not permit executing consequential actions.');
    }
    if (context.approvalGranted !== true) {
      blockers.push(`Human approval is required for action: ${action}.`);
    }
  }

  return Object.freeze({
    allowed: blockers.length === 0,
    policy,
    impact,
    action,
    approvalRequired,
    requirements: Object.freeze(requirements),
    blockers: Object.freeze(blockers),
    uncertainty: policy.labelHypotheses ? 'Label assumptions, hypotheses, and unknowns explicitly.' : null,
  });
}


/** Resolve a named task override, falling back to the configured default preset. */
export function resolveTaskPolicy(taskPolicies = {}, taskType) {
  if (!taskPolicies || typeof taskPolicies !== 'object' || Array.isArray(taskPolicies)) {
    throw new TypeError('taskPolicies must be an object.');
  }
  if (typeof taskType !== 'string' || !taskType.trim()) {
    throw new TypeError('taskType must be a non-empty string.');
  }
  const defaultPreset = taskPolicies.default ?? 'guided';
  const override = taskPolicies.overrides?.[taskType] ?? {};
  if (!override || typeof override !== 'object' || Array.isArray(override)) {
    throw new TypeError(`Task policy override for "${taskType}" must be an object.`);
  }
  return Object.freeze({
    ...createTaskPolicy({ preset: override.preset ?? defaultPreset, ...override }),
    taskType,
    source: Object.hasOwn(taskPolicies.overrides ?? {}, taskType) ? 'override' : 'default',
  });
}
