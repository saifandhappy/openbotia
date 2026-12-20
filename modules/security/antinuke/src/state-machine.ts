export interface PanicRoleSnapshot {
  readonly roleId: string;
  readonly permissions: string;
  readonly position: number;
}

export interface PanicChannelSnapshot {
  readonly channelId: string;
  readonly sendPermissionState: Record<string, boolean | null>;
  readonly categoryId: string | null;
}

export interface PanicSnapshot {
  readonly id: string;
  readonly guildId: string;
  readonly createdAt: string;
  readonly persisted: true;
  readonly roles: readonly PanicRoleSnapshot[];
  readonly channels: readonly PanicChannelSnapshot[];
  readonly guildSafety: Readonly<{
    invitesPaused: boolean;
    directMessagesPaused: boolean;
  }>;
}

export type PanicState =
  | Readonly<{ phase: "inactive" }>
  | Readonly<{ phase: "activation_planned"; plan: PanicMutationPlan }>
  | Readonly<{ phase: "active"; plan: PanicMutationPlan }>
  | Readonly<{ phase: "restore_planned"; plan: PanicRestorePlan }>
  | Readonly<{ phase: "restoring"; plan: PanicRestorePlan }>;

export interface PanicMutationPlan {
  readonly id: string;
  readonly kind: "activate_panic";
  readonly snapshot: PanicSnapshot;
  readonly reason: string;
  readonly actorId: string;
  readonly affectedRoleIds: readonly string[];
  readonly affectedChannelIds: readonly string[];
  readonly guard: Readonly<{
    confirmationRequired: true;
    reversible: true;
    confirmation: `confirm:${string}`;
    rollback: "restore_persisted_snapshot";
  }>;
}

export interface PanicRestorePlan {
  readonly id: string;
  readonly kind: "restore_panic";
  readonly activationPlanId: string;
  readonly snapshot: PanicSnapshot;
  readonly actorId: string;
  readonly guard: Readonly<{
    confirmationRequired: true;
    reversible: true;
    confirmation: `confirm:${string}`;
    rollback: "reapply_panic_snapshot_delta";
  }>;
}

export class PanicStateMachine {
  #state: PanicState = { phase: "inactive" };

  get state(): PanicState {
    return structuredClone(this.#state);
  }

  planActivation(
    input: Readonly<{ snapshot: PanicSnapshot; reason: string; actorId: string }>,
  ): PanicMutationPlan {
    if (this.#state.phase !== "inactive") {
      throw new Error(`Cannot activate panic mode while phase is "${this.#state.phase}".`);
    }
    validatePanicSnapshot(input.snapshot);
    const id = `panic:${input.snapshot.id}:activate`;
    const plan: PanicMutationPlan = {
      id,
      kind: "activate_panic",
      snapshot: input.snapshot,
      reason: input.reason.trim(),
      actorId: input.actorId,
      affectedRoleIds: input.snapshot.roles.map((role) => role.roleId),
      affectedChannelIds: input.snapshot.channels.map((channel) => channel.channelId),
      guard: {
        confirmationRequired: true,
        reversible: true,
        confirmation: `confirm:${id}`,
        rollback: "restore_persisted_snapshot",
      },
    };
    if (plan.reason.length === 0 || plan.reason.length > 500) {
      throw new Error("Panic reason must contain 1 to 500 characters.");
    }
    this.#state = { phase: "activation_planned", plan };
    return structuredClone(plan);
  }

  confirmActivation(planId: string, confirmation: string): PanicMutationPlan {
    if (this.#state.phase !== "activation_planned") {
      throw new Error(`Cannot confirm panic activation from phase "${this.#state.phase}".`);
    }
    const plan = this.#state.plan;
    if (plan.id !== planId || confirmation !== plan.guard.confirmation) {
      throw new Error("Panic activation requires its exact confirmation token.");
    }
    this.#state = { phase: "active", plan };
    return structuredClone(plan);
  }

  planRestore(actorId: string): PanicRestorePlan {
    if (this.#state.phase !== "active") {
      throw new Error(`Cannot restore panic mode while phase is "${this.#state.phase}".`);
    }
    const activation = this.#state.plan;
    const id = `panic:${activation.snapshot.id}:restore`;
    const plan: PanicRestorePlan = {
      id,
      kind: "restore_panic",
      activationPlanId: activation.id,
      snapshot: activation.snapshot,
      actorId,
      guard: {
        confirmationRequired: true,
        reversible: true,
        confirmation: `confirm:${id}`,
        rollback: "reapply_panic_snapshot_delta",
      },
    };
    this.#state = { phase: "restore_planned", plan };
    return structuredClone(plan);
  }

  confirmRestore(planId: string, confirmation: string): PanicRestorePlan {
    if (this.#state.phase !== "restore_planned") {
      throw new Error(`Cannot confirm panic restore from phase "${this.#state.phase}".`);
    }
    const plan = this.#state.plan;
    if (plan.id !== planId || confirmation !== plan.guard.confirmation) {
      throw new Error("Panic restore requires its exact confirmation token.");
    }
    this.#state = { phase: "restoring", plan };
    return structuredClone(plan);
  }

  completeRestore(planId: string): void {
    if (this.#state.phase !== "restoring" || this.#state.plan.id !== planId) {
      throw new Error("Only the active restore plan may be completed.");
    }
    this.#state = { phase: "inactive" };
  }

  markRestoreFailed(planId: string): void {
    if (
      (this.#state.phase !== "restoring" && this.#state.phase !== "restore_planned") ||
      this.#state.plan.id !== planId
    ) {
      throw new Error("Only the active restore plan may be retried.");
    }
    const snapshotPlan = this.#state.plan;
    this.#state = { phase: "restore_planned", plan: snapshotPlan };
  }
}

export function validatePanicSnapshot(snapshot: PanicSnapshot): void {
  if (snapshot.persisted !== true) {
    throw new Error("Panic snapshot must be persisted before any mutation.");
  }
  if (!snapshot.id || !snapshot.guildId || !Number.isFinite(Date.parse(snapshot.createdAt))) {
    throw new Error("Panic snapshot identity or timestamp is invalid.");
  }
  assertUnique(
    snapshot.roles.map((role) => role.roleId),
    "role",
  );
  assertUnique(
    snapshot.channels.map((channel) => channel.channelId),
    "channel",
  );
  for (const role of snapshot.roles) {
    if (!role.roleId || !/^\d+$/.test(role.permissions) || role.position < 0) {
      throw new Error(`Invalid panic snapshot role "${role.roleId}".`);
    }
  }
  for (const channel of snapshot.channels) {
    if (!channel.channelId) {
      throw new Error("Panic snapshot channels require ids.");
    }
    for (const value of Object.values(channel.sendPermissionState)) {
      if (value !== true && value !== false && value !== null) {
        throw new Error(`Invalid permission override for channel "${channel.channelId}".`);
      }
    }
  }
}

function assertUnique(values: readonly string[], kind: string): void {
  if (values.some((value) => value.length === 0) || new Set(values).size !== values.length) {
    throw new Error(`Panic snapshot has duplicate or empty ${kind} ids.`);
  }
}
