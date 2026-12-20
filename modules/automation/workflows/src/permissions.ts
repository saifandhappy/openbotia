import type { WorkflowAction, WorkflowDefinition, WorkflowStep } from "./definition.js";

export interface WorkflowRoleContext {
  readonly id: string;
  readonly position: number;
  readonly managed: boolean;
  readonly dangerous: boolean;
}

export interface WorkflowPermissionContext {
  readonly authorIsOwner: boolean;
  readonly authorPermissions: ReadonlySet<string>;
  readonly authorTopRolePosition: number;
  readonly botPermissions: ReadonlySet<string>;
  readonly botTopRolePosition: number;
  readonly permissionRevision: number;
  readonly outboundEnabled: boolean;
  readonly roles: ReadonlyMap<string, WorkflowRoleContext>;
  readonly ownerApprovedWorkflow: boolean;
}

export interface WorkflowPermissionResult {
  readonly allowed: boolean;
  readonly violations: ReadonlyArray<
    Readonly<{
      stepId: string;
      code:
        | "missing_author_permission"
        | "missing_bot_permission"
        | "stale_author_permissions"
        | "role_above_author"
        | "role_above_bot"
        | "managed_role"
        | "dangerous_role_without_owner"
        | "outbound_disabled"
        | "destructive_target_not_confined";
    }>
  >;
}

export interface WorkflowMemberTarget {
  readonly id: string;
  readonly isOwner: boolean;
  readonly isBot: boolean;
  readonly topRolePosition: number;
}

const actionPermissions = {
  send_message: "manage_messages",
  add_role: "manage_roles",
  remove_role: "manage_roles",
  set_nickname: "manage_nicknames",
  timeout: "moderate_members",
  kick: "kick_members",
  ban: "ban_members",
  delete_message: "manage_messages",
  create_channel: "manage_channels",
  rename_channel: "manage_channels",
  lock_channel: "manage_channels",
  unlock_channel: "manage_channels",
  set_slowmode: "manage_channels",
} as const;

export function validateWorkflowPermissions(
  workflow: WorkflowDefinition,
  context: WorkflowPermissionContext,
): WorkflowPermissionResult {
  const violations: WorkflowPermissionResult["violations"][number][] = [];
  if (workflow.author.permissionRevision !== context.permissionRevision) {
    violations.push({
      stepId: "<workflow>",
      code: "stale_author_permissions",
    });
  }
  visitSteps(workflow.steps, context, violations);
  return { allowed: violations.length === 0, violations };
}

export function validateRuntimeWorkflowPermission(
  workflow: WorkflowDefinition,
  context: WorkflowPermissionContext,
  action: WorkflowAction,
  target: WorkflowMemberTarget | null,
): WorkflowPermissionResult {
  const step: WorkflowStep = { id: "<runtime>", action };
  const violations: WorkflowPermissionResult["violations"][number][] = [];
  validateStep(step, context, violations);
  if (workflow.author.permissionRevision !== context.permissionRevision) {
    violations.push({ stepId: step.id, code: "stale_author_permissions" });
  }
  const memberAction =
    action.kind === "set_nickname" ||
    action.kind === "timeout" ||
    action.kind === "kick" ||
    action.kind === "ban" ||
    action.kind === "add_role" ||
    action.kind === "remove_role";
  if (!memberAction) {
    return { allowed: violations.length === 0, violations };
  }
  if (target === null || target.id === workflow.author.id || target.isOwner || target.isBot) {
    violations.push({ stepId: step.id, code: "destructive_target_not_confined" });
    return { allowed: false, violations };
  }
  if (
    (!context.authorIsOwner && target.topRolePosition >= context.authorTopRolePosition) ||
    target.topRolePosition >= context.botTopRolePosition
  ) {
    violations.push({ stepId: step.id, code: "destructive_target_not_confined" });
  }
  return { allowed: violations.length === 0, violations };
}

function visitSteps(
  steps: readonly WorkflowStep[],
  context: WorkflowPermissionContext,
  violations: WorkflowPermissionResult["violations"][number][],
): void {
  for (const step of steps) {
    validateStep(step, context, violations);
    if (step.action.kind === "branch") {
      visitSteps(step.action.thenSteps, context, violations);
      visitSteps(step.action.elseSteps, context, violations);
    }
  }
}

function validateStep(
  step: WorkflowStep,
  context: WorkflowPermissionContext,
  violations: WorkflowPermissionResult["violations"][number][],
): void {
  const action = step.action;
  const permission = actionPermissions[action.kind as keyof typeof actionPermissions];
  if (
    permission !== undefined &&
    !context.authorIsOwner &&
    !context.authorPermissions.has(permission)
  ) {
    violations.push({ stepId: step.id, code: "missing_author_permission" });
  }
  if (permission !== undefined && !context.botPermissions.has(permission)) {
    violations.push({ stepId: step.id, code: "missing_bot_permission" });
  }
  if (action.kind === "add_role" || action.kind === "remove_role") {
    const role = context.roles.get(action.roleId);
    if (role === undefined) {
      violations.push({ stepId: step.id, code: "destructive_target_not_confined" });
      return;
    }
    if (role.position >= context.authorTopRolePosition && !context.authorIsOwner) {
      violations.push({ stepId: step.id, code: "role_above_author" });
    }
    if (role.position >= context.botTopRolePosition) {
      violations.push({ stepId: step.id, code: "role_above_bot" });
    }
    if (role.managed) {
      violations.push({ stepId: step.id, code: "managed_role" });
    }
    if (action.kind === "add_role" && role.dangerous && !context.ownerApprovedWorkflow) {
      violations.push({ stepId: step.id, code: "dangerous_role_without_owner" });
    }
  }
  if (action.kind === "outbound" && !context.outboundEnabled) {
    violations.push({ stepId: step.id, code: "outbound_disabled" });
  }
  if (
    isDestructiveAction(action) &&
    !("id" in action) &&
    action.kind !== "run_workflow" &&
    action.kind !== "wait"
  ) {
    // Variable targets are intentionally forbidden by the permission-confinement model.
    if (
      typeof action === "object" &&
      Object.values(action).some((value) => typeof value === "string" && value.includes("{{"))
    ) {
      violations.push({ stepId: step.id, code: "destructive_target_not_confined" });
    }
  }
}

export function isDestructiveAction(action: WorkflowAction): boolean {
  return new Set<WorkflowAction["kind"]>([
    "add_role",
    "remove_role",
    "set_nickname",
    "timeout",
    "kick",
    "ban",
    "delete_message",
    "create_channel",
    "rename_channel",
    "lock_channel",
    "unlock_channel",
    "set_slowmode",
    "set_value",
    "outbound",
  ]).has(action.kind);
}
