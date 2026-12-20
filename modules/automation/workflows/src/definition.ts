export type WorkflowTrigger =
  | Readonly<{ kind: "member_joined" }>
  | Readonly<{ kind: "message_sent"; channelId: string | null }>
  | Readonly<{ kind: "moderation_case"; caseType: string | null }>
  | Readonly<{ kind: "manual" }>
  | Readonly<{ kind: "schedule"; expression: string }>;

export type WorkflowVariableValue = string | number | boolean | null;

export type WorkflowCondition =
  | Readonly<{
      kind: "compare";
      left: string;
      operator: "eq" | "ne" | "gt" | "lt" | "contains";
      right: WorkflowVariableValue;
    }>
  | Readonly<{ kind: "member_has_role"; roleId: string; expected: boolean }>
  | Readonly<{ kind: "member_has_permission"; permission: string; expected: boolean }>
  | Readonly<{ kind: "channel_is"; channelId: string }>
  | Readonly<{ kind: "all"; conditions: readonly WorkflowCondition[] }>
  | Readonly<{ kind: "any"; conditions: readonly WorkflowCondition[] }>;

export type WorkflowAction =
  | Readonly<{ kind: "send_message"; channelId: string; content: string }>
  | Readonly<{ kind: "add_role"; roleId: string }>
  | Readonly<{ kind: "remove_role"; roleId: string }>
  | Readonly<{ kind: "set_nickname"; value: string }>
  | Readonly<{ kind: "timeout"; durationMs: number }>
  | Readonly<{ kind: "kick" }>
  | Readonly<{ kind: "ban"; reason: string }>
  | Readonly<{ kind: "delete_message"; messageId: string }>
  | Readonly<{ kind: "create_channel"; name: string }>
  | Readonly<{ kind: "rename_channel"; channelId: string; name: string }>
  | Readonly<{ kind: "lock_channel"; channelId: string }>
  | Readonly<{ kind: "unlock_channel"; channelId: string }>
  | Readonly<{ kind: "set_slowmode"; channelId: string; seconds: number }>
  | Readonly<{
      kind: "set_value";
      scope: "guild" | "member";
      key: string;
      value: WorkflowVariableValue;
    }>
  | Readonly<{ kind: "run_workflow"; workflowId: string }>
  | Readonly<{ kind: "outbound"; url: string; method: "POST"; body: string }>
  | Readonly<{ kind: "wait"; durationMs: number }>
  | Readonly<{
      kind: "branch";
      condition: WorkflowCondition;
      thenSteps: readonly WorkflowStep[];
      elseSteps: readonly WorkflowStep[];
    }>
  | Readonly<{ kind: "stop" }>;

export interface WorkflowStep {
  readonly id: string;
  readonly action: WorkflowAction;
  readonly condition?: WorkflowCondition;
  readonly continueOnError?: boolean;
}

export interface WorkflowDefinition {
  readonly id: string;
  readonly guildId: string;
  readonly name: string;
  readonly version: number;
  readonly trigger: WorkflowTrigger;
  readonly steps: readonly WorkflowStep[];
  readonly author: Readonly<{ id: string; permissionRevision: number }>;
  readonly ownerApprovedDangerousRoles: boolean;
  readonly createdAt: number;
}

export interface WorkflowValidation {
  readonly valid: boolean;
  readonly errors: readonly string[];
  readonly stepCount: number;
}

export interface WorkflowEventContext {
  readonly runId: string;
  readonly workflowIds: readonly string[];
  readonly variables: Readonly<Record<string, WorkflowVariableValue>>;
  readonly memberRoleIds: readonly string[];
  readonly memberPermissions: ReadonlySet<string>;
  readonly channelId: string | null;
  readonly chainDepth: number;
}

export function validateWorkflowDefinition(
  workflow: WorkflowDefinition,
  limits: Readonly<{ maxSteps: number; maxDepth: number; maxWaitMs: number }>,
): WorkflowValidation {
  const errors: string[] = [];
  if (!workflow.id || workflow.id.length > 191 || !workflow.guildId) {
    errors.push("workflow id and guild id are required");
  }
  if (!workflow.name.trim() || workflow.name.length > 100) {
    errors.push("workflow name must contain 1 to 100 characters");
  }
  if (!Number.isInteger(workflow.version) || workflow.version < 1) {
    errors.push("workflow version must be a positive integer");
  }
  if (!Number.isFinite(workflow.createdAt) || workflow.createdAt < 0) {
    errors.push("workflow createdAt is invalid");
  }
  let count = 0;
  const ids = new Set<string>();
  const visit = (steps: readonly WorkflowStep[], depth: number): void => {
    if (depth > limits.maxDepth) {
      errors.push(`workflow nesting exceeds ${limits.maxDepth}`);
      return;
    }
    for (const step of steps) {
      count += 1;
      if (!step.id || ids.has(step.id))
        errors.push(`duplicate or empty workflow step "${step.id}"`);
      ids.add(step.id);
      if (
        step.action.kind === "wait" &&
        (!Number.isFinite(step.action.durationMs) ||
          step.action.durationMs < 1 ||
          step.action.durationMs > limits.maxWaitMs)
      ) {
        errors.push(`wait step "${step.id}" exceeds safe duration bounds`);
      }
      if (step.action.kind === "outbound" && step.action.url.length > 2_048) {
        errors.push(`outbound step "${step.id}" has an oversized URL`);
      }
      if (step.action.kind === "set_value" && !/^[a-zA-Z0-9_.:-]{1,191}$/.test(step.action.key)) {
        errors.push(`data key in step "${step.id}" is invalid`);
      }
      if (
        step.action.kind === "send_message" &&
        (step.action.content.length === 0 || step.action.content.length > 4_000)
      ) {
        errors.push(`message step "${step.id}" has invalid content length`);
      }
      if (step.action.kind === "branch") {
        visit(step.action.thenSteps, depth + 1);
        visit(step.action.elseSteps, depth + 1);
      }
    }
  };
  visit(workflow.steps, 0);
  if (count > limits.maxSteps) {
    errors.push(`workflow exceeds ${limits.maxSteps} steps`);
  }
  return { valid: errors.length === 0, errors, stepCount: count };
}

export function evaluateWorkflowCondition(
  condition: WorkflowCondition,
  event: WorkflowEventContext,
): boolean {
  switch (condition.kind) {
    case "compare": {
      const left = event.variables[condition.left] ?? lookupSpecial(event, condition.left);
      return compare(left, condition.operator, condition.right);
    }
    case "member_has_role":
      return event.memberRoleIds.includes(condition.roleId) === condition.expected;
    case "member_has_permission":
      return event.memberPermissions.has(condition.permission) === condition.expected;
    case "channel_is":
      return event.channelId === condition.channelId;
    case "all":
      return condition.conditions.every((nested) => evaluateWorkflowCondition(nested, event));
    case "any":
      return condition.conditions.some((nested) => evaluateWorkflowCondition(nested, event));
  }
}

export type WorkflowDefinitionState =
  | Readonly<{ phase: "draft"; definition: WorkflowDefinition }>
  | Readonly<{ phase: "review"; definition: WorkflowDefinition; permissionRevision: number }>
  | Readonly<{ phase: "enabled"; definition: WorkflowDefinition; approval: `confirm:${string}` }>
  | Readonly<{ phase: "paused"; definition: WorkflowDefinition; reason: string }>
  | Readonly<{ phase: "disabled"; definition: WorkflowDefinition }>
  | Readonly<{ phase: "deleted"; definitionId: string; version: number }>;

export class WorkflowDefinitionStateMachine {
  #state: WorkflowDefinitionState;

  constructor(definition: WorkflowDefinition) {
    this.#state = { phase: "draft", definition: structuredClone(definition) };
  }

  get state(): WorkflowDefinitionState {
    return structuredClone(this.#state);
  }

  submitForReview(permissionRevision: number): void {
    if (this.#state.phase !== "draft" && this.#state.phase !== "disabled") {
      throw new Error(`Workflow cannot be submitted from phase "${this.#state.phase}".`);
    }
    if (!Number.isInteger(permissionRevision) || permissionRevision < 0) {
      throw new Error("Permission revision is invalid.");
    }
    this.#state = { phase: "review", definition: this.#state.definition, permissionRevision };
  }

  enable(
    expectedRevision: number,
    approvedAtRevision: number,
    confirmation: string,
  ): `confirm:${string}` {
    if (this.#state.phase !== "review") {
      throw new Error(`Workflow cannot be enabled from phase "${this.#state.phase}".`);
    }
    if (
      expectedRevision !== this.#state.permissionRevision ||
      approvedAtRevision !== this.#state.permissionRevision ||
      expectedRevision !== this.#state.definition.author.permissionRevision ||
      confirmation !==
        `confirm-enable:${this.#state.definition.id}:v${this.#state.definition.version}`
    ) {
      throw new Error("Workflow enable approval is stale or invalid.");
    }
    const approval = confirmation as `confirm:${string}`;
    this.#state = { phase: "enabled", definition: this.#state.definition, approval };
    return approval;
  }

  permissionsChanged(reason: string): void {
    if (this.#state.phase !== "enabled") {
      throw new Error("Only an enabled workflow is paused when permissions change.");
    }
    this.#state = {
      phase: "paused",
      definition: this.#state.definition,
      reason: reason.slice(0, 500),
    };
  }

  disable(reason: string): void {
    if (this.#state.phase === "deleted") {
      throw new Error("A deleted workflow cannot be disabled.");
    }
    this.#state = {
      phase: "disabled",
      definition: this.#state.definition,
    };
    void reason;
  }

  edit(next: WorkflowDefinition): void {
    if (this.#state.phase !== "draft" && this.#state.phase !== "disabled") {
      throw new Error("Enabled workflows must be disabled before editing.");
    }
    if (
      next.id !== this.#state.definition.id ||
      next.version !== this.#state.definition.version + 1
    ) {
      throw new Error("Workflow edit must preserve id and increment version exactly once.");
    }
    this.#state = { phase: "draft", definition: structuredClone(next) };
  }

  delete(confirmation: string): void {
    if (this.#state.phase !== "disabled") {
      throw new Error("Workflow deletion requires the disabled state.");
    }
    if (
      confirmation !==
      `confirm-delete:${this.#state.definition.id}:v${this.#state.definition.version}`
    ) {
      throw new Error("Workflow deletion requires exact confirmation.");
    }
    this.#state = {
      phase: "deleted",
      definitionId: this.#state.definition.id,
      version: this.#state.definition.version,
    };
  }
}

function compare(
  left: WorkflowVariableValue | undefined,
  operator: Extract<WorkflowCondition, { kind: "compare" }>["operator"],
  right: WorkflowVariableValue,
): boolean {
  if (operator === "eq") return left === right;
  if (operator === "ne") return left !== right;
  if (operator === "gt" || operator === "lt") {
    if (typeof left !== "number" || typeof right !== "number") return false;
    return operator === "gt" ? left > right : left < right;
  }
  return typeof left === "string" && typeof right === "string" && left.includes(right);
}

function lookupSpecial(
  event: WorkflowEventContext,
  name: string,
): WorkflowVariableValue | undefined {
  if (name === "channelId") return event.channelId;
  if (name === "chainDepth") return event.chainDepth;
  return undefined;
}
