import type { AntiraidAction, GatedMemberAction } from "./policy.js";

export interface MassJoinConfiguration {
  readonly threshold: number;
  readonly windowMs: number;
  readonly quietPeriodMs: number;
  readonly punish: boolean;
  readonly action: AntiraidAction;
  readonly lockChannels: boolean;
  readonly shutters: boolean;
  readonly raiseVerification: boolean;
}

export interface SafetySnapshot {
  readonly id: string;
  readonly persisted: true;
  readonly verificationLevel: number;
  readonly lockedChannelIds: readonly string[];
  readonly invitesPaused: boolean;
  readonly directMessagesPaused: boolean;
}

export interface RaidActivationPlan {
  readonly id: string;
  readonly kind: "raid_activate";
  readonly joinedMemberIds: readonly string[];
  readonly configuration: MassJoinConfiguration;
  readonly snapshot: SafetySnapshot;
  readonly guard: Readonly<{
    confirmationRequired: true;
    reversible: true;
    confirmation: `confirm:${string}`;
    rollback: "restore_raid_safety_snapshot";
  }>;
}

export interface RaidEndPlan {
  readonly id: string;
  readonly kind: "raid_end";
  readonly activationPlanId: string;
  readonly snapshot: SafetySnapshot;
  readonly reverseActions: readonly GatedMemberAction[];
  readonly reason: "manual" | "quiet" | "not_a_raid";
  readonly guard: Readonly<{
    confirmationRequired: true;
    reversible: true;
    confirmation: `confirm:${string}`;
    rollback: "reapply_raid_delta";
  }>;
}

export type RaidState =
  | Readonly<{ phase: "idle"; joins: readonly JoinStamp[] }>
  | Readonly<{
      phase: "activation_planned";
      activation: RaidActivationPlan;
      joins: readonly JoinStamp[];
    }>
  | Readonly<{ phase: "active"; activation: RaidActivationPlan; joins: readonly JoinStamp[] }>
  | Readonly<{
      phase: "ending_planned";
      plan: RaidEndPlan;
      activation: RaidActivationPlan;
      joins: readonly JoinStamp[];
    }>
  | Readonly<{
      phase: "ending";
      plan: RaidEndPlan;
      activation: RaidActivationPlan;
      joins: readonly JoinStamp[];
    }>;

interface JoinStamp {
  readonly memberId: string;
  readonly at: number;
}

export class RaidStateMachine {
  #state: RaidState = { phase: "idle", joins: [] };
  readonly #configuration: MassJoinConfiguration;

  constructor(configuration: MassJoinConfiguration) {
    const errors = validateMassJoinConfiguration(configuration);
    if (errors.length > 0) {
      throw new Error(`Invalid antiraid configuration: ${errors.join("; ")}`);
    }
    this.#configuration = structuredClone(configuration);
  }

  get state(): RaidState {
    return structuredClone(this.#state);
  }

  recordJoin(
    memberId: string,
    at: number,
    snapshot: SafetySnapshot,
  ): "observing" | RaidActivationPlan {
    if (!memberId || !Number.isFinite(at) || at < 0) {
      throw new Error("Join member id and time must be valid.");
    }
    if (this.#state.phase === "active") {
      if (this.#state.joins.some((join) => join.memberId === memberId)) {
        return this.#state.activation;
      }
      const cutoff = at - this.#configuration.windowMs;
      const joins = [...this.#state.joins.filter((join) => join.at >= cutoff), { memberId, at }];
      this.#state = { phase: "active", activation: this.#state.activation, joins };
      return this.#state.activation;
    }
    if (this.#state.phase !== "idle") {
      throw new Error(`Cannot record a join while raid phase is "${this.#state.phase}".`);
    }
    if (this.#state.joins.some((join) => join.memberId === memberId)) {
      return "observing";
    }
    const cutoff = at - this.#configuration.windowMs;
    const joins = [...this.#state.joins.filter((join) => join.at >= cutoff), { memberId, at }];
    this.#state = { phase: "idle", joins };
    if (joins.length < this.#configuration.threshold) {
      return "observing";
    }
    validateSafetySnapshot(snapshot);
    const id = `raid:${snapshot.id}:${at}`;
    const activation: RaidActivationPlan = {
      id,
      kind: "raid_activate",
      joinedMemberIds: joins.map((join) => join.memberId),
      configuration: structuredClone(this.#configuration),
      snapshot,
      guard: {
        confirmationRequired: true,
        reversible: true,
        confirmation: `confirm:${id}`,
        rollback: "restore_raid_safety_snapshot",
      },
    };
    this.#state = { phase: "activation_planned", activation, joins };
    return structuredClone(activation);
  }

  confirmActivation(planId: string, confirmation: string): RaidActivationPlan {
    if (this.#state.phase !== "activation_planned") {
      throw new Error(`Cannot activate raid state from phase "${this.#state.phase}".`);
    }
    const { activation, joins } = this.#state;
    if (activation.id !== planId || activation.guard.confirmation !== confirmation) {
      throw new Error("Raid activation requires its exact confirmation token.");
    }
    this.#state = { phase: "active", activation, joins };
    return structuredClone(activation);
  }

  planEnd(
    actorNow: number,
    reason: RaidEndPlan["reason"],
    reverseActions: readonly GatedMemberAction[] = [],
  ): RaidEndPlan {
    if (this.#state.phase !== "active") {
      throw new Error(`Cannot plan raid end while phase is "${this.#state.phase}".`);
    }
    if (!Number.isFinite(actorNow) || actorNow < 0) {
      throw new Error("Raid end timestamp is invalid.");
    }
    const { activation, joins } = this.#state;
    const id = `${activation.id}:end:${actorNow}`;
    const plan: RaidEndPlan = {
      id,
      kind: "raid_end",
      activationPlanId: activation.id,
      snapshot: activation.snapshot,
      reverseActions: [...reverseActions],
      reason,
      guard: {
        confirmationRequired: true,
        reversible: true,
        confirmation: `confirm:${id}`,
        rollback: "reapply_raid_delta",
      },
    };
    this.#state = { phase: "ending_planned", plan, activation, joins };
    return structuredClone(plan);
  }

  planAutomaticEnd(now: number): RaidEndPlan | undefined {
    if (this.#state.phase !== "active") {
      return undefined;
    }
    const lastJoin = this.#state.joins.at(-1);
    if (!lastJoin || now - lastJoin.at < this.#configuration.quietPeriodMs) {
      return undefined;
    }
    return this.planEnd(now, "quiet");
  }

  confirmEnd(planId: string, confirmation: string): RaidEndPlan {
    if (this.#state.phase !== "ending_planned") {
      throw new Error(`Cannot end raid state from phase "${this.#state.phase}".`);
    }
    const { plan, activation, joins } = this.#state;
    if (plan.id !== planId || plan.guard.confirmation !== confirmation) {
      throw new Error("Raid end requires its exact confirmation token.");
    }
    this.#state = { phase: "ending", plan, activation, joins };
    return structuredClone(plan);
  }

  completeEnd(planId: string): void {
    if (this.#state.phase !== "ending" || this.#state.plan.id !== planId) {
      throw new Error("Only the confirmed raid end plan may complete.");
    }
    this.#state = { phase: "idle", joins: [] };
  }
}

export function planRaidMemberAction(
  activation: RaidActivationPlan,
  memberId: string,
  joinedAt: number,
): GatedMemberAction | undefined {
  if (!activation.configuration.punish) {
    return undefined;
  }
  if (!memberId || !Number.isFinite(joinedAt) || joinedAt < 0) {
    throw new Error("Raid member target and join time are invalid.");
  }
  const id = `${activation.id}:member:${memberId}:${joinedAt}`;
  const rollback = {
    ban: "unban",
    kick: "invite_restore",
    timeout: "remove_timeout",
    jail: "unjail",
  } as const;
  return {
    id,
    memberId,
    kind: activation.configuration.action,
    reason: "raid",
    guard: {
      confirmationRequired: true,
      reversible: true,
      confirmation: `confirm:${id}`,
      rollback: rollback[activation.configuration.action],
    },
  };
}

export function validateMassJoinConfiguration(
  configuration: MassJoinConfiguration,
): readonly string[] {
  const errors: string[] = [];
  if (
    !Number.isInteger(configuration.threshold) ||
    configuration.threshold < 2 ||
    configuration.threshold > 100
  ) {
    errors.push("threshold must be an integer from 2 to 100");
  }
  if (
    !Number.isInteger(configuration.windowMs) ||
    configuration.windowMs < 10_000 ||
    configuration.windowMs > 600_000
  ) {
    errors.push("windowMs must be an integer from 10000 to 600000");
  }
  if (!Number.isInteger(configuration.quietPeriodMs) || configuration.quietPeriodMs <= 0) {
    errors.push("quietPeriodMs must be a positive integer");
  }
  if (configuration.raiseVerification && !configuration.shutters) {
    errors.push("verification cannot be raised unless shutters are enabled");
  }
  return errors;
}

function validateSafetySnapshot(snapshot: SafetySnapshot): void {
  if (!snapshot.id || snapshot.persisted !== true) {
    throw new Error("Raid safety snapshot must be persisted before activation.");
  }
  if (!Number.isInteger(snapshot.verificationLevel) || snapshot.verificationLevel < 0) {
    throw new Error("Raid safety snapshot verification level is invalid.");
  }
  if (new Set(snapshot.lockedChannelIds).size !== snapshot.lockedChannelIds.length) {
    throw new Error("Raid safety snapshot cannot contain duplicate channels.");
  }
}
