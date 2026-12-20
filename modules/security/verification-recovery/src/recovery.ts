export type RecoveryEventKind =
  "ban" | "kick" | "role_removed" | "channel_deleted" | "role_deleted";

export interface RecoveryJournalEvent {
  readonly id: string;
  readonly kind: RecoveryEventKind;
  readonly actorId: string;
  readonly subjectId: string;
  readonly occurredAt: number;
  readonly before: Record<string, unknown> | null;
}

export interface RecoverySelection {
  readonly actorId?: string;
  readonly from: number;
  readonly until: number;
  readonly kind?: RecoveryEventKind;
}

export interface RecoveryActionPlan {
  readonly id: string;
  readonly sourceEventId: string;
  readonly kind: "unban_member" | "restore_member_role" | "restore_channel" | "restore_role";
  readonly targetId: string;
  readonly guard: Readonly<{
    confirmationRequired: true;
    reversible: true;
    confirmation: `confirm:${string}`;
    rollback: "reban_member" | "remove_restored_role" | "archive_restored_resource";
  }>;
}

export interface RecoveryPreview {
  readonly id: string;
  readonly selected: readonly RecoveryActionPlan[];
  readonly unavailable: readonly Readonly<{
    eventId: string;
    reason: "kicked_members_cannot_be_restored" | "missing_before_snapshot";
  }>[];
}

export type RecoveryState =
  | Readonly<{ phase: "draft" }>
  | Readonly<{ phase: "previewed"; preview: RecoveryPreview }>
  | Readonly<{ phase: "running"; preview: RecoveryPreview; completedActionIds: readonly string[] }>
  | Readonly<{ phase: "paused"; preview: RecoveryPreview; completedActionIds: readonly string[] }>
  | Readonly<{ phase: "completed"; preview: RecoveryPreview }>
  | Readonly<{ phase: "rolled_back"; preview: RecoveryPreview }>;

export function buildRecoveryPreview(
  journal: readonly RecoveryJournalEvent[],
  selection: RecoverySelection,
): RecoveryPreview {
  if (
    !Number.isFinite(selection.from) ||
    !Number.isFinite(selection.until) ||
    selection.from >= selection.until
  ) {
    throw new Error("Recovery selection must contain a finite, ordered time range.");
  }
  const selected: RecoveryActionPlan[] = [];
  const unavailable: RecoveryPreview["unavailable"][number][] = [];
  for (const event of journal) {
    if (
      event.occurredAt < selection.from ||
      event.occurredAt > selection.until ||
      (selection.actorId !== undefined && event.actorId !== selection.actorId) ||
      (selection.kind !== undefined && event.kind !== selection.kind)
    ) {
      continue;
    }
    if (event.kind === "kick") {
      unavailable.push({ eventId: event.id, reason: "kicked_members_cannot_be_restored" });
      continue;
    }
    if (event.kind !== "ban" && event.before === null) {
      unavailable.push({ eventId: event.id, reason: "missing_before_snapshot" });
      continue;
    }
    selected.push(recoveryAction(event));
  }
  return {
    id: `recovery:${selection.from}:${selection.until}:${selection.actorId ?? "any"}`,
    selected,
    unavailable,
  };
}

export class RecoveryStateMachine {
  #state: RecoveryState = { phase: "draft" };

  get state(): RecoveryState {
    return structuredClone(this.#state);
  }

  preview(preview: RecoveryPreview): void {
    if (this.#state.phase !== "draft") {
      throw new Error("Recovery preview can only be created in draft state.");
    }
    const ids = preview.selected.map((action) => action.id);
    if (new Set(ids).size !== ids.length) {
      throw new Error("Recovery preview contains duplicate actions.");
    }
    this.#state = { phase: "previewed", preview: structuredClone(preview) };
  }

  confirm(confirmations: Readonly<Record<string, string>>): readonly RecoveryActionPlan[] {
    if (this.#state.phase !== "previewed") {
      throw new Error("Recovery must be previewed before confirmation.");
    }
    for (const action of this.#state.preview.selected) {
      if (confirmations[action.id] !== action.guard.confirmation) {
        throw new Error(`Recovery action "${action.id}" is missing its exact confirmation.`);
      }
    }
    this.#state = {
      phase: "running",
      preview: this.#state.preview,
      completedActionIds: [],
    };
    return structuredClone(this.#state.preview.selected);
  }

  markActionCompleted(actionId: string): void {
    if (this.#state.phase !== "running") {
      throw new Error("Recovery actions can complete only while running.");
    }
    if (!this.#state.preview.selected.some((action) => action.id === actionId)) {
      throw new Error("Recovery action is not part of the confirmed preview.");
    }
    if (!this.#state.completedActionIds.includes(actionId)) {
      this.#state = {
        ...this.#state,
        completedActionIds: [...this.#state.completedActionIds, actionId],
      };
    }
  }

  pause(): void {
    if (this.#state.phase !== "running") {
      throw new Error("Only running recovery jobs can be paused.");
    }
    this.#state = {
      phase: "paused",
      preview: this.#state.preview,
      completedActionIds: this.#state.completedActionIds,
    };
  }

  resume(): void {
    if (this.#state.phase !== "paused") {
      throw new Error("Only paused recovery jobs can be resumed.");
    }
    this.#state = {
      phase: "running",
      preview: this.#state.preview,
      completedActionIds: this.#state.completedActionIds,
    };
  }

  complete(): void {
    if (this.#state.phase !== "running") {
      throw new Error("Only running recovery jobs can complete.");
    }
    if (this.#state.completedActionIds.length !== this.#state.preview.selected.length) {
      throw new Error("Recovery cannot complete before every selected action is acknowledged.");
    }
    this.#state = { phase: "completed", preview: this.#state.preview };
  }

  rollback(confirmation: string): void {
    if (this.#state.phase !== "completed" && this.#state.phase !== "running") {
      throw new Error("Recovery rollback requires a completed or running job.");
    }
    if (confirmation !== `confirm-rollback:${this.#state.preview.id}`) {
      throw new Error("Recovery rollback requires its exact confirmation.");
    }
    this.#state = { phase: "rolled_back", preview: this.#state.preview };
  }
}

function recoveryAction(event: RecoveryJournalEvent): RecoveryActionPlan {
  const kinds = {
    ban: ["unban_member", "reban_member"],
    kick: ["restore_channel", "archive_restored_resource"],
    role_removed: ["restore_member_role", "remove_restored_role"],
    channel_deleted: ["restore_channel", "archive_restored_resource"],
    role_deleted: ["restore_role", "archive_restored_resource"],
  } as const;
  const [kind, rollback] = kinds[event.kind];
  const id = `recover:${event.id}`;
  return {
    id,
    sourceEventId: event.id,
    kind,
    targetId: event.subjectId,
    guard: {
      confirmationRequired: true,
      reversible: true,
      confirmation: `confirm:${id}`,
      rollback,
    },
  };
}
