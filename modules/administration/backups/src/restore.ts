import { createHash } from "node:crypto";

import {
  checksumSnapshotContent,
  type SnapshotContent,
  type SnapshotRole,
  validateBackupSnapshot,
} from "./snapshot.js";
import type { BackupSnapshot } from "./snapshot.js";

export interface RestoreSelection {
  readonly roles: boolean;
  readonly channels: boolean;
  readonly settings: boolean;
  readonly members: boolean;
  readonly bans: boolean;
  readonly removeMissing: boolean;
}

export interface RestoreActionPlan {
  readonly id: string;
  readonly kind:
    | "create_role"
    | "update_role"
    | "delete_role"
    | "create_channel"
    | "update_channel"
    | "delete_channel"
    | "update_settings"
    | "restore_member_roles"
    | "restore_bans";
  readonly sourceId: string | null;
  readonly order: number;
  readonly dangerousPermissions: boolean;
  readonly before: unknown;
  readonly after: unknown;
  readonly guard: Readonly<{
    confirmationRequired: true;
    reversible: true;
    confirmation: `confirm:${string}`;
    rollback: "delete_created" | "restore_before_value";
  }>;
}

export interface BackupRestorePlan {
  readonly id: string;
  readonly snapshotId: string;
  readonly guildId: string;
  readonly selection: RestoreSelection;
  readonly planHash: string;
  readonly actions: readonly RestoreActionPlan[];
  readonly guard: Readonly<{
    confirmationRequired: true;
    reversible: true;
    confirmation: `confirm:${string}`;
    rollback: "reverse_applied_actions";
  }>;
}

export type RestoreState =
  | Readonly<{ phase: "idle" }>
  | Readonly<{ phase: "planned"; plan: BackupRestorePlan }>
  | Readonly<{ phase: "running"; plan: BackupRestorePlan; completedActionIds: readonly string[] }>
  | Readonly<{ phase: "paused"; plan: BackupRestorePlan; completedActionIds: readonly string[] }>
  | Readonly<{ phase: "completed"; plan: BackupRestorePlan; completedActionIds: readonly string[] }>
  | Readonly<{
      phase: "failed";
      plan: BackupRestorePlan;
      completedActionIds: readonly string[];
      error: string;
    }>
  | Readonly<{ phase: "rolled_back"; plan: BackupRestorePlan }>;

const dangerousBits =
  (1n << 3n) |
  (1n << 5n) |
  (1n << 28n) |
  (1n << 4n) |
  (1n << 29n) |
  (1n << 1n) |
  (1n << 2n) |
  (1n << 40n) |
  (1n << 17n) |
  (1n << 30n) |
  (1n << 34n) |
  (1n << 13n) |
  (1n << 27n) |
  (1n << 7n);

export function hasDangerousPermissions(permissions: string): boolean {
  if (!/^\d{1,30}$/.test(permissions)) {
    throw new Error("Permissions must be a bounded decimal bitfield.");
  }
  return (BigInt(permissions) & dangerousBits) !== 0n;
}

export function buildRestorePlan(
  snapshot: BackupSnapshot,
  current: SnapshotContent,
  selection: RestoreSelection,
): BackupRestorePlan {
  const validation = validateBackupSnapshot(snapshot);
  if (!validation.valid) {
    throw new Error(`Cannot restore invalid snapshot: ${validation.errors.join("; ")}`);
  }
  if (snapshot.content.guild.id !== current.guild.id) {
    throw new Error("A backup cannot be restored into a different guild.");
  }
  if (
    !selection.roles &&
    !selection.channels &&
    !selection.settings &&
    !selection.members &&
    !selection.bans
  ) {
    throw new Error("Restore selection must contain at least one component.");
  }
  if (!selection.roles && selection.channels && snapshot.content.channels.length > 0) {
    const roleReferences = snapshot.content.channels.some((channel) =>
      channel.overwrites.some((overwrite) => overwrite.targetType === "role"),
    );
    if (roleReferences) {
      throw new Error("Channel restore requires roles when role overwrites are present.");
    }
  }

  const actions: RestoreActionPlan[] = [];
  if (selection.roles) {
    appendEntityActions(
      actions,
      "role",
      snapshot.content.roles,
      current.roles,
      (role) => hasDangerousPermissions((role as SnapshotRole).permissions),
      selection.removeMissing,
    );
  }
  if (selection.channels) {
    appendEntityActions(
      actions,
      "channel",
      snapshot.content.channels,
      current.channels,
      () => false,
      selection.removeMissing,
    );
  }
  if (
    selection.settings &&
    canonicalString(snapshot.content.botSettings) !== canonicalString(current.botSettings)
  ) {
    actions.push(
      action(
        "update_settings",
        "settings",
        current.botSettings,
        snapshot.content.botSettings,
        500,
        false,
      ),
    );
  }
  if (selection.members) {
    if (canonicalString(current.memberRoles) !== canonicalString(snapshot.content.memberRoles)) {
      actions.push(
        action(
          "restore_member_roles",
          "member_roles",
          current.memberRoles,
          snapshot.content.memberRoles,
          600,
          false,
        ),
      );
    }
  }
  if (selection.bans) {
    if (canonicalString(current.bans) !== canonicalString(snapshot.content.bans)) {
      actions.push(action("restore_bans", "bans", current.bans, snapshot.content.bans, 700, false));
    }
  }
  const planHash = createHash("sha256")
    .update(
      JSON.stringify({
        snapshot: snapshot.id,
        checksum: checksumSnapshotContent(snapshot.content),
        selection,
        actions: actions.map(({ id, kind, sourceId, order, before, after }) => ({
          id,
          kind,
          sourceId,
          order,
          before,
          after,
        })),
      }),
    )
    .digest("hex");
  const id = `restore:${snapshot.id}:${planHash.slice(0, 16)}`;
  return {
    id,
    snapshotId: snapshot.id,
    guildId: snapshot.guildId,
    selection,
    planHash,
    actions,
    guard: {
      confirmationRequired: true,
      reversible: true,
      confirmation: `confirm:${id}`,
      rollback: "reverse_applied_actions",
    },
  };
}

export class RestoreStateMachine {
  #state: RestoreState = { phase: "idle" };

  get state(): RestoreState {
    return structuredClone(this.#state);
  }

  plan(plan: BackupRestorePlan): void {
    if (this.#state.phase !== "idle") {
      throw new Error(
        "A restore must be completed or rolled back before another plan is accepted.",
      );
    }
    if (plan.actions.some((item) => item.guard.confirmationRequired !== true)) {
      throw new Error("Every restore action must be confirmation-gated.");
    }
    this.#state = { phase: "planned", plan: structuredClone(plan) };
  }

  confirm(planId: string, planHash: string, confirmation: string): readonly RestoreActionPlan[] {
    if (this.#state.phase !== "planned") {
      throw new Error("Restore confirmation requires a planned state.");
    }
    if (
      this.#state.plan.id !== planId ||
      this.#state.plan.planHash !== planHash ||
      this.#state.plan.guard.confirmation !== confirmation
    ) {
      throw new Error("Restore requires the exact plan id, hash, and confirmation token.");
    }
    this.#state = {
      phase: "running",
      plan: this.#state.plan,
      completedActionIds: [],
    };
    return structuredClone(this.#state.plan.actions);
  }

  nextAction(): RestoreActionPlan | undefined {
    if (this.#state.phase !== "running") return undefined;
    const state = this.#state;
    return structuredClone(
      state.plan.actions.find((action) => !state.completedActionIds.includes(action.id)),
    );
  }

  markCompleted(actionId: string): void {
    if (this.#state.phase !== "running") {
      throw new Error("Restore actions complete only in the running state.");
    }
    if (!this.#state.plan.actions.some((action) => action.id === actionId)) {
      throw new Error("The action is not part of the confirmed restore plan.");
    }
    if (!this.#state.completedActionIds.includes(actionId)) {
      this.#state = {
        phase: "running",
        plan: this.#state.plan,
        completedActionIds: [...this.#state.completedActionIds, actionId],
      };
    }
  }

  pause(): void {
    if (this.#state.phase !== "running") {
      throw new Error("Only a running restore can pause.");
    }
    this.#state = {
      phase: "paused",
      plan: this.#state.plan,
      completedActionIds: this.#state.completedActionIds,
    };
  }

  resume(): void {
    if (this.#state.phase !== "paused") {
      throw new Error("Only a paused restore can resume.");
    }
    this.#state = {
      phase: "running",
      plan: this.#state.plan,
      completedActionIds: this.#state.completedActionIds,
    };
  }

  finish(): void {
    if (this.#state.phase !== "running") {
      throw new Error("Only a running restore can finish.");
    }
    if (this.#state.completedActionIds.length !== this.#state.plan.actions.length) {
      throw new Error("Restore cannot finish with incomplete actions.");
    }
    this.#state = {
      phase: "completed",
      plan: this.#state.plan,
      completedActionIds: this.#state.completedActionIds,
    };
  }

  fail(error: string): void {
    if (this.#state.phase !== "running") {
      throw new Error("Only a running restore can fail.");
    }
    this.#state = {
      phase: "failed",
      plan: this.#state.plan,
      completedActionIds: this.#state.completedActionIds,
      error: error.slice(0, 500),
    };
  }

  rollback(planId: string, confirmation: string): void {
    if (
      this.#state.phase !== "running" &&
      this.#state.phase !== "completed" &&
      this.#state.phase !== "failed"
    ) {
      throw new Error("Rollback is unavailable in the current restore state.");
    }
    const plan = this.#state.plan;
    if (plan.id !== planId || confirmation !== `confirm-rollback:${plan.id}`) {
      throw new Error("Restore rollback requires its exact confirmation token.");
    }
    this.#state = { phase: "rolled_back", plan };
  }
}

function appendEntityActions<T extends { readonly id: string }>(
  output: RestoreActionPlan[],
  entity: "role" | "channel",
  desired: readonly T[],
  current: readonly T[],
  dangerous: (entity: T) => boolean,
  removeMissing: boolean,
): void {
  const desiredById = new Map(desired.map((item) => [item.id, item]));
  const currentById = new Map(current.map((item) => [item.id, item]));
  for (const item of desired) {
    const before = currentById.get(item.id);
    if (before !== undefined && canonicalString(before) === canonicalString(item)) {
      continue;
    }
    output.push(
      action(
        `${before === undefined ? "create" : "update"}_${entity}` as RestoreActionPlan["kind"],
        item.id,
        before ?? null,
        item,
        entity === "role" ? 100 : 300,
        dangerous(item),
      ),
    );
  }
  if (removeMissing) {
    for (const item of current) {
      if (!desiredById.has(item.id)) {
        output.push(
          action(
            `delete_${entity}` as RestoreActionPlan["kind"],
            item.id,
            item,
            null,
            entity === "role" ? 150 : 350,
            false,
          ),
        );
      }
    }
  }
}

function action(
  kind: RestoreActionPlan["kind"],
  sourceId: string,
  before: unknown,
  after: unknown,
  order: number,
  dangerousPermissions: boolean,
): RestoreActionPlan {
  const id = `action:${kind}:${sourceId}:${stableHash({ before, after })}`;
  return {
    id,
    kind,
    sourceId:
      kind === "update_settings" || sourceId === "member_roles" || sourceId === "bans"
        ? null
        : sourceId,
    order,
    dangerousPermissions,
    before,
    after,
    guard: {
      confirmationRequired: true,
      reversible: true,
      confirmation: `confirm:${id}`,
      rollback: before === null ? "delete_created" : "restore_before_value",
    },
  };
}

function stableHash(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex").slice(0, 16);
}

function canonicalString(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  return canonicalObjectString(value, new Set<object>());
}

function canonicalObjectString(value: unknown, seen: Set<object>): string {
  if (
    value === null ||
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean"
  ) {
    return JSON.stringify(value);
  }
  if (typeof value !== "object" || seen.has(value)) {
    throw new Error("Restore state contains a non-JSON or cyclic value.");
  }
  seen.add(value);
  let result: string;
  if (Array.isArray(value)) {
    result = `[${value.map((item) => canonicalObjectString(item, seen)).join(",")}]`;
  } else {
    const record = value as Record<string, unknown>;
    result = `{${Object.keys(record)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonicalObjectString(record[key], seen)}`)
      .join(",")}}`;
  }
  seen.delete(value);
  return result;
}
