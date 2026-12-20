import {
  evaluateWorkflowCondition,
  type WorkflowAction,
  type WorkflowDefinition,
  type WorkflowEventContext,
  type WorkflowStep,
} from "./definition.js";

export interface WorkflowActionPlan {
  readonly id: string;
  readonly runId: string;
  readonly stepId: string;
  readonly action: WorkflowAction;
  readonly dryRun: boolean;
  readonly guard: Readonly<{
    confirmationRequired: true;
    reversible: true;
    confirmation: `confirm:${string}`;
    rollback:
      | "restore_previous_member_state"
      | "restore_previous_channel_state"
      | "restore_previous_message"
      | "restore_previous_value"
      | "cancel_outbound_request"
      | "no_external_state_change";
  }>;
}

export interface WorkflowStepResult {
  readonly stepId: string;
  readonly status: "planned" | "applied" | "skipped" | "failed";
  readonly startedAt: number;
  readonly completedAt: number;
  readonly detail?: string;
}

export interface WorkflowRunSnapshot {
  readonly id: string;
  readonly workflowId: string;
  readonly workflowVersion: number;
  readonly guildId: string;
  readonly phase: "queued" | "running" | "waiting" | "succeeded" | "failed" | "cancelled";
  readonly stepIndex: number;
  readonly dryRun: boolean;
  readonly event: WorkflowEventContext;
  readonly results: readonly WorkflowStepResult[];
  readonly waitUntil: number | null;
  readonly failedReason: string | null;
}

export class WorkflowRunRateLimiter {
  readonly #starts = new Map<string, readonly number[]>();
  readonly #limitPerHour: number;

  constructor(limitPerHour: number) {
    if (!Number.isInteger(limitPerHour) || limitPerHour < 1) {
      throw new Error("Workflow run limit must be a positive integer.");
    }
    this.#limitPerHour = limitPerHour;
  }

  allow(workflowId: string, now: number): boolean {
    const cutoff = now - 3_600_000;
    const recent = (this.#starts.get(workflowId) ?? []).filter((time) => time >= cutoff);
    if (recent.length >= this.#limitPerHour) return false;
    this.#starts.set(workflowId, [...recent, now]);
    return true;
  }
}

export class WorkflowRunStateMachine {
  #state: WorkflowRunSnapshot;
  readonly #workflow: WorkflowDefinition;
  readonly #steps: readonly WorkflowStep[];

  constructor(
    workflow: WorkflowDefinition,
    event: WorkflowEventContext,
    options: Readonly<{ dryRun?: boolean; chainDepthLimit?: number }> = {},
  ) {
    assertRunContext(workflow, event, options.chainDepthLimit ?? 5);
    this.#workflow = structuredClone(workflow);
    this.#steps = expandBranches(workflow.steps, event);
    this.#state = {
      id: event.runId,
      workflowId: workflow.id,
      workflowVersion: workflow.version,
      guildId: workflow.guildId,
      phase: "queued",
      stepIndex: 0,
      dryRun: options.dryRun ?? false,
      event: structuredClone(event),
      results: [],
      waitUntil: null,
      failedReason: null,
    };
  }

  static restore(
    workflow: WorkflowDefinition,
    snapshot: WorkflowRunSnapshot,
    chainDepthLimit = 5,
  ): WorkflowRunStateMachine {
    if (
      snapshot.workflowId !== workflow.id ||
      snapshot.workflowVersion !== workflow.version ||
      snapshot.guildId !== workflow.guildId
    ) {
      throw new Error("Workflow run snapshot does not match its definition version.");
    }
    assertRunContext(workflow, snapshot.event, chainDepthLimit);
    const machine = new WorkflowRunStateMachine(workflow, snapshot.event, {
      dryRun: snapshot.dryRun,
      chainDepthLimit,
    });
    machine.#state = structuredClone(snapshot);
    return machine;
  }

  get state(): WorkflowRunSnapshot {
    return structuredClone(this.#state);
  }

  snapshot(): WorkflowRunSnapshot {
    return structuredClone(this.#state);
  }

  start(now: number): void {
    if (this.#state.phase !== "queued") {
      throw new Error("Only a queued workflow run can start.");
    }
    if (!Number.isFinite(now)) {
      throw new Error("Workflow start time is invalid.");
    }
    this.#state = { ...this.#state, phase: "running" };
  }

  planNext(approval: string, now: number): WorkflowActionPlan | undefined {
    if (this.#state.phase === "waiting") {
      if (this.#state.waitUntil === null || now < this.#state.waitUntil) return undefined;
      this.#state = { ...this.#state, phase: "running", waitUntil: null };
    }
    if (this.#state.phase !== "running") {
      return undefined;
    }
    if (!approval.startsWith("confirm:")) {
      throw new Error("Workflow run has no valid enable approval.");
    }
    const step = this.#steps[this.#state.stepIndex];
    if (step === undefined) {
      this.#state = { ...this.#state, phase: "succeeded" };
      return undefined;
    }
    if (
      step.condition !== undefined &&
      !evaluateWorkflowCondition(step.condition, this.#state.event)
    ) {
      this.#record(step, "skipped", now, "condition did not match");
      this.#state = { ...this.#state, stepIndex: this.#state.stepIndex + 1 };
      return this.planNext(approval, now);
    }
    if (step.action.kind === "wait") {
      this.#state = {
        ...this.#state,
        phase: "waiting",
        waitUntil: now + step.action.durationMs,
      };
      this.#record(step, "planned", now, `wait until ${this.#state.waitUntil}`);
      this.#state = { ...this.#state, stepIndex: this.#state.stepIndex + 1 };
      return undefined;
    }
    if (step.action.kind === "stop") {
      this.#record(step, "applied", now, "stopped by workflow");
      this.#state = { ...this.#state, phase: "succeeded" };
      return undefined;
    }
    if (step.action.kind === "branch") {
      this.#record(step, "planned", now, "branch selected");
      this.#state = { ...this.#state, stepIndex: this.#state.stepIndex + 1 };
      return this.planNext(approval, now);
    }
    const id = `${this.#state.id}:${step.id}:v${this.#workflow.version}`;
    return {
      id,
      runId: this.#state.id,
      stepId: step.id,
      action: step.action,
      dryRun: this.#state.dryRun,
      guard: {
        confirmationRequired: true,
        reversible: true,
        confirmation: `confirm:${id}:${approval}`,
        rollback: rollbackFor(step.action),
      },
    };
  }

  confirmPlan(plan: WorkflowActionPlan, confirmation: string): WorkflowActionPlan {
    if (plan.dryRun) {
      throw new Error("Dry-run plans cannot be executed.");
    }
    if (
      plan.runId !== this.#state.id ||
      confirmation !== plan.guard.confirmation ||
      this.#steps[this.#state.stepIndex]?.id !== plan.stepId
    ) {
      throw new Error("Workflow action requires its exact confirmation and current step.");
    }
    return structuredClone(plan);
  }

  markApplied(plan: WorkflowActionPlan, now: number): void {
    if (this.#state.phase !== "running") {
      throw new Error("A workflow action can apply only to a running run.");
    }
    const step = this.#steps[this.#state.stepIndex];
    if (step?.id !== plan.stepId) {
      throw new Error("Applied workflow action is not the current step.");
    }
    this.#record(step, plan.dryRun ? "planned" : "applied", now);
    this.#state = { ...this.#state, stepIndex: this.#state.stepIndex + 1 };
  }

  markFailed(stepId: string, error: string, now: number): void {
    if (this.#state.phase !== "running") {
      throw new Error("A workflow action can fail only to a running run.");
    }
    const step = this.#steps[this.#state.stepIndex];
    if (step?.id !== stepId) {
      throw new Error("Failed workflow action is not the current step.");
    }
    this.#record(step, "failed", now, error);
    if (step.continueOnError) {
      this.#state = { ...this.#state, stepIndex: this.#state.stepIndex + 1 };
    } else {
      this.#state = { ...this.#state, phase: "failed", failedReason: error.slice(0, 500) };
    }
  }

  cancel(reason: string): void {
    if (
      this.#state.phase === "succeeded" ||
      this.#state.phase === "failed" ||
      this.#state.phase === "cancelled"
    ) {
      throw new Error(`A terminal workflow run cannot be cancelled from "${this.#state.phase}".`);
    }
    this.#state = {
      ...this.#state,
      phase: "cancelled",
      failedReason: reason.slice(0, 500),
    };
  }

  #record(
    step: WorkflowStep,
    status: WorkflowStepResult["status"],
    now: number,
    detail?: string,
  ): void {
    const result: WorkflowStepResult = {
      stepId: step.id,
      status,
      startedAt: now,
      completedAt: now,
      ...(detail === undefined ? {} : { detail }),
    };
    this.#state = { ...this.#state, results: [...this.#state.results, result] };
  }
}

function assertRunContext(
  workflow: WorkflowDefinition,
  event: WorkflowEventContext,
  chainDepthLimit: number,
): void {
  if (!Number.isInteger(chainDepthLimit) || chainDepthLimit < 1) {
    throw new Error("Workflow chain-depth limit is invalid.");
  }
  if (event.workflowIds.includes(workflow.id)) {
    throw new Error("A workflow event cannot trigger the same workflow twice.");
  }
  if (event.chainDepth > chainDepthLimit) {
    throw new Error("Workflow chain depth limit exceeded.");
  }
  if (!event.runId || event.runId.length > 191) {
    throw new Error("Workflow run id is invalid.");
  }
}

function rollbackFor(action: WorkflowAction): WorkflowActionPlan["guard"]["rollback"] {
  if (
    action.kind === "add_role" ||
    action.kind === "remove_role" ||
    action.kind === "set_nickname" ||
    action.kind === "timeout" ||
    action.kind === "kick" ||
    action.kind === "ban"
  ) {
    return "restore_previous_member_state";
  }
  if (action.kind === "delete_message") return "restore_previous_message";
  if (
    action.kind === "create_channel" ||
    action.kind === "rename_channel" ||
    action.kind === "lock_channel" ||
    action.kind === "unlock_channel" ||
    action.kind === "set_slowmode"
  ) {
    return "restore_previous_channel_state";
  }
  if (action.kind === "set_value") return "restore_previous_value";
  if (action.kind === "outbound") return "cancel_outbound_request";
  return "no_external_state_change";
}

function expandBranches(
  steps: readonly WorkflowStep[],
  event: WorkflowEventContext,
): readonly WorkflowStep[] {
  const expanded: WorkflowStep[] = [];
  for (const step of steps) {
    expanded.push(step);
    if (step.action.kind === "branch") {
      const selected = evaluateWorkflowCondition(step.action.condition, event)
        ? step.action.thenSteps
        : step.action.elseSteps;
      expanded.push(...expandBranches(selected, event));
    }
  }
  return expanded;
}
