import { describe, expect, it } from "vitest";

import {
  WorkflowDefinitionStateMachine,
  WorkflowRunRateLimiter,
  WorkflowRunStateMachine,
  evaluateWorkflowCondition,
  validateOutboundUrl,
  validateWorkflowPermissions,
  validateWorkflowDefinition,
  validateRuntimeWorkflowPermission,
} from "../src/index.js";
import type {
  WorkflowDefinition,
  WorkflowEventContext,
  WorkflowPermissionContext,
} from "../src/index.js";

const workflow: WorkflowDefinition = {
  id: "workflow",
  guildId: "guild",
  name: "On join",
  version: 1,
  trigger: { kind: "member_joined" },
  steps: [
    {
      id: "ban",
      action: { kind: "ban", reason: "policy" },
      condition: {
        kind: "compare",
        left: "score",
        operator: "gt",
        right: 90,
      },
    },
    { id: "wait", action: { kind: "wait", durationMs: 10_000 } },
    {
      id: "dangerous-role",
      action: { kind: "add_role", roleId: "dangerous" },
    },
  ],
  author: { id: "author", permissionRevision: 4 },
  ownerApprovedDangerousRoles: false,
  createdAt: 1_000,
};

const permissions: WorkflowPermissionContext = {
  authorIsOwner: false,
  authorPermissions: new Set(["ban_members"]),
  authorTopRolePosition: 5,
  botPermissions: new Set(["ban_members", "manage_roles"]),
  botTopRolePosition: 10,
  permissionRevision: 4,
  outboundEnabled: false,
  roles: new Map([
    ["dangerous", { id: "dangerous", position: 2, managed: false, dangerous: true }],
  ]),
  ownerApprovedWorkflow: false,
};

function event(): WorkflowEventContext {
  return {
    runId: "run",
    workflowIds: [],
    variables: { score: 100 },
    memberRoleIds: [],
    memberPermissions: new Set(),
    channelId: "channel",
    chainDepth: 0,
  };
}

describe("workflow confinement", () => {
  it("rejects missing author permissions and owner-unapproved dangerous roles", () => {
    const result = validateWorkflowPermissions(workflow, {
      ...permissions,
      authorPermissions: new Set(),
    });
    expect(result.allowed).toBe(false);
    expect(result.violations).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ stepId: "ban", code: "missing_author_permission" }),
        expect.objectContaining({
          stepId: "dangerous-role",
          code: "dangerous_role_without_owner",
        }),
      ]),
    );
  });

  it("rejects role hierarchy, managed roles, and stale permission snapshots", () => {
    const result = validateWorkflowPermissions(workflow, {
      ...permissions,
      permissionRevision: 5,
      authorTopRolePosition: 1,
      roles: new Map([
        ["dangerous", { id: "dangerous", position: 3, managed: true, dangerous: false }],
      ]),
    });

    expect(result.violations.map((violation) => violation.code)).toEqual(
      expect.arrayContaining(["stale_author_permissions", "role_above_author", "managed_role"]),
    );
  });

  it("confines runtime punishment targets to below the author and bot", () => {
    const result = validateRuntimeWorkflowPermission(
      workflow,
      permissions,
      { kind: "ban", reason: "policy" },
      { id: "owner", isOwner: true, isBot: false, topRolePosition: 100 },
    );
    expect(result.allowed).toBe(false);
    expect(result.violations).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: "destructive_target_not_confined" }),
      ]),
    );
  });

  it("validates limits and expands safe conditions without interpolation", () => {
    expect(
      validateWorkflowDefinition(
        {
          ...workflow,
          steps: [{ id: "wait", action: { kind: "wait", durationMs: 31 * 86_400_000 } }],
        },
        { maxSteps: 10, maxDepth: 4, maxWaitMs: 30 * 86_400_000 },
      ).valid,
    ).toBe(false);
    expect(
      evaluateWorkflowCondition(
        { kind: "member_has_role", roleId: "staff", expected: false },
        { ...event(), memberRoleIds: ["member"] },
      ),
    ).toBe(true);
  });
});

describe("workflow run state", () => {
  it("is confirmation-gated, resumable at a wait, and cannot run a dry plan", () => {
    const definition: WorkflowDefinition = {
      ...workflow,
      steps: [
        { id: "wait", action: { kind: "wait", durationMs: 10_000 } },
        { id: "ban", action: { kind: "ban", reason: "policy" } },
      ],
    };
    const machine = new WorkflowRunStateMachine(definition, event());
    machine.start(1_000);
    expect(machine.planNext("confirm:approval", 1_000)).toBeUndefined();
    expect(machine.state.phase).toBe("waiting");
    const restored = WorkflowRunStateMachine.restore(definition, machine.snapshot());
    const plan = restored.planNext("confirm:approval", 11_000);
    expect(plan?.stepId).toBe("ban");
    expect(() => restored.confirmPlan(plan!, "wrong")).toThrow(/exact confirmation/);
    restored.confirmPlan(plan!, plan!.guard.confirmation);
    restored.markApplied(plan!, 11_001);
    restored.planNext("confirm:approval", 11_002);
    expect(restored.state.phase).toBe("succeeded");

    const dry = new WorkflowRunStateMachine(
      { ...definition, steps: [definition.steps[1]!] },
      event(),
      { dryRun: true },
    );
    dry.start(1);
    const dryPlan = dry.planNext("confirm:approval", 1);
    expect(() => dry.confirmPlan(dryPlan!, dryPlan!.guard.confirmation)).toThrow(/Dry-run/);
  });

  it("blocks self-trigger loops, excess chains, and run floods", () => {
    expect(
      () =>
        new WorkflowRunStateMachine(workflow, {
          ...event(),
          workflowIds: ["workflow"],
        }),
    ).toThrow(/same workflow/);
    expect(
      () =>
        new WorkflowRunStateMachine(workflow, {
          ...event(),
          chainDepth: 6,
        }),
    ).toThrow(/depth limit/);
    const limiter = new WorkflowRunRateLimiter(2);
    expect(limiter.allow("workflow", 1)).toBe(true);
    expect(limiter.allow("workflow", 2)).toBe(true);
    expect(limiter.allow("workflow", 3)).toBe(false);
  });

  it("requires a fresh permission revision before enable and pauses on loss", () => {
    const definitionState = new WorkflowDefinitionStateMachine(workflow);
    definitionState.submitForReview(4);
    expect(() => definitionState.enable(3, 4, "confirm-enable:workflow:v1")).toThrow(/stale/);
    const approval = definitionState.enable(4, 4, "confirm-enable:workflow:v1");
    expect(approval).toBe("confirm-enable:workflow:v1");
    definitionState.permissionsChanged("author lost Ban Members");
    expect(definitionState.state.phase).toBe("paused");
  });
});

describe("workflow outbound confinement", () => {
  it("rejects private, link-local, local, redirected-resolution, and credential URLs", () => {
    expect(() =>
      validateOutboundUrl("https://example.test/hook", {
        hostname: "example.test",
        addresses: ["127.0.0.1"],
      }),
    ).toThrow(/private/);
    expect(() =>
      validateOutboundUrl("https://redirect.test/hook", {
        hostname: "example.test",
        addresses: ["8.8.8.8"],
      }),
    ).toThrow(/resolution/);
    expect(() =>
      validateOutboundUrl("https://user:secret@example.test/hook", {
        hostname: "example.test",
        addresses: ["8.8.8.8"],
      }),
    ).toThrow(/credentials/);
  });
});
