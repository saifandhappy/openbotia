export const ANTINUKE_MODULES = [
  "ban",
  "kick",
  "prune",
  "botadd",
  "role_delete",
  "role_create",
  "role_update",
  "channel_delete",
  "channel_create",
  "channel_update",
  "guild_update",
  "webhook",
  "emoji",
  "member_roles",
] as const;

export type AntinukeModule = (typeof ANTINUKE_MODULES)[number];
export type AntinukePunishment = "ban" | "kick" | "strip";

export interface AntinukePolicy {
  readonly module: AntinukeModule;
  readonly enabled: boolean;
  readonly threshold: number;
  readonly windowMs: number;
  readonly punishment: AntinukePunishment;
}

export interface AntinukeEvent {
  readonly id: string;
  readonly actorId: string;
  readonly module: AntinukeModule;
  readonly occurredAt: number;
  readonly targetId?: string;
  readonly ownerId: string;
  readonly ownerActed: boolean;
  readonly actorIsBotAction: boolean;
}

export interface AntinukeActorContext {
  readonly whitelistedMemberIds: ReadonlySet<string>;
  readonly trustedMemberIds: ReadonlySet<string>;
}

export interface ReversibleGuard {
  readonly confirmationRequired: true;
  readonly reversible: true;
  readonly confirmation: `confirm:${string}`;
  readonly rollback: Readonly<{
    kind: "unban" | "invite_restore" | "restore_roles" | "restore_webhook" | "restore_message";
    reference: string;
  }>;
}

export interface AntinukePunishmentPlan {
  readonly kind: "antinuke_punishment";
  readonly id: string;
  readonly actorId: string;
  readonly module: AntinukeModule;
  readonly action: AntinukePunishment;
  readonly observedEvents: readonly string[];
  readonly guard: ReversibleGuard;
}

export type AntinukeDecision =
  | Readonly<{ kind: "ignored"; reason: "disabled" | "owner" | "whitelisted" }>
  | Readonly<{ kind: "observing"; count: number }>
  | Readonly<{ kind: "punish"; plan: AntinukePunishmentPlan }>;

const rollbackKind = {
  ban: "unban",
  kick: "invite_restore",
  strip: "restore_roles",
} as const;

export class AntinukeWindow {
  private readonly events = new Map<string, Array<{ readonly id: string; readonly at: number }>>();
  private readonly triggered = new Set<string>();

  record(event: AntinukeEvent, windowMs: number): number {
    assertWindow(event, windowMs);
    const key = `${event.actorId}\0${event.module}`;
    const cutoff = event.occurredAt - windowMs;
    const retained = (this.events.get(key) ?? []).filter((entry) => entry.at >= cutoff);
    if (!retained.some((entry) => entry.id === event.id)) {
      retained.push({ id: event.id, at: event.occurredAt });
    }
    this.events.set(key, retained);
    return retained.length;
  }

  markTriggered(actorId: string, module: AntinukeModule): boolean {
    const key = `${actorId}\0${module}`;
    if (this.triggered.has(key)) return false;
    this.triggered.add(key);
    return true;
  }

  markDisarmed(actorId: string, module: AntinukeModule): void {
    this.triggered.delete(`${actorId}\0${module}`);
  }

  reset(actorId?: string, module?: AntinukeModule): void {
    if (actorId === undefined && module === undefined) {
      this.events.clear();
      this.triggered.clear();
      return;
    }
    for (const key of this.events.keys()) {
      if (
        (actorId === undefined || key.startsWith(`${actorId}\0`)) &&
        (module === undefined || key.endsWith(`\0${module}`))
      ) {
        this.events.delete(key);
        this.triggered.delete(key);
      }
    }
  }
}

export function validateAntinukePolicy(policy: AntinukePolicy): readonly string[] {
  const errors: string[] = [];
  if (!Number.isInteger(policy.threshold) || policy.threshold < 1 || policy.threshold > 100) {
    errors.push("threshold must be an integer from 1 to 100");
  }
  if (
    !Number.isInteger(policy.windowMs) ||
    policy.windowMs < 10_000 ||
    policy.windowMs > 3_600_000
  ) {
    errors.push("windowMs must be an integer from 10000 to 3600000");
  }
  if (!ANTINUKE_MODULES.includes(policy.module)) {
    errors.push("unknown antinuke module");
  }
  return errors;
}

export function evaluateAntinukeEvent(
  event: AntinukeEvent,
  policy: AntinukePolicy,
  actor: AntinukeActorContext,
  window: AntinukeWindow,
): AntinukeDecision {
  const errors = validateAntinukePolicy(policy);
  if (errors.length > 0) {
    throw new Error(`Invalid antinuke policy: ${errors.join("; ")}`);
  }
  if (!policy.enabled) {
    return { kind: "ignored", reason: "disabled" };
  }
  if (event.ownerActed || event.actorId === event.ownerId) {
    return { kind: "ignored", reason: "owner" };
  }
  if (actor.whitelistedMemberIds.has(event.actorId)) {
    return { kind: "ignored", reason: "whitelisted" };
  }

  const count = window.record(event, policy.windowMs);
  if (count < policy.threshold) {
    window.markDisarmed(event.actorId, event.module);
    return { kind: "observing", count };
  }
  if (!window.markTriggered(event.actorId, event.module)) {
    return { kind: "observing", count };
  }

  const id = `${event.id}:${event.module}:${event.actorId}:${count}`;
  const rollbackReference = event.targetId ?? `${event.actorId}:${event.id}`;
  return {
    kind: "punish",
    plan: {
      kind: "antinuke_punishment",
      id,
      actorId: event.actorId,
      module: event.module,
      action: policy.punishment,
      observedEvents: [event.id],
      guard: {
        confirmationRequired: true,
        reversible: true,
        confirmation: `confirm:${id}`,
        rollback: {
          kind: rollbackKind[policy.punishment],
          reference: rollbackReference,
        },
      },
    },
  };
}

export interface WebhookFirewallInput {
  readonly webhookId: string;
  readonly allowedWebhookIds: ReadonlySet<string>;
  readonly content: string;
  readonly removeUntrusted: boolean;
}

export type WebhookFirewallDecision =
  | Readonly<{ kind: "allow" }>
  | Readonly<{
      kind: "block";
      reason: "mention" | "link";
      deleteMessage: true;
      removeWebhook: boolean;
      actions: readonly WebhookFirewallAction[];
    }>;

export interface WebhookFirewallAction {
  readonly id: string;
  readonly kind: "delete_message" | "remove_webhook";
  readonly targetId: string;
  readonly guard: ReversibleGuard;
}

export function decideWebhookMessage(input: WebhookFirewallInput): WebhookFirewallDecision {
  if (input.allowedWebhookIds.has(input.webhookId)) {
    return { kind: "allow" };
  }
  const mention = /@(everyone|here)\b|<@(?:!|&)?\d{1,20}>/i.test(input.content);
  const link = /(?:https?:\/\/|www\.)\S+/i.test(input.content);
  if (!mention && !link) {
    return { kind: "allow" };
  }
  const messageReference = `${input.webhookId}:${compactSignature(input.content)}`;
  const actions: WebhookFirewallAction[] = [
    webhookAction("delete_message", messageReference, "restore_message"),
  ];
  if (input.removeUntrusted) {
    actions.push(webhookAction("remove_webhook", input.webhookId, "restore_webhook"));
  }
  return {
    kind: "block",
    reason: mention ? "mention" : "link",
    deleteMessage: true,
    removeWebhook: input.removeUntrusted,
    actions,
  };
}

export function acceptAntinukeConfirmation<T extends { readonly guard: ReversibleGuard }>(
  plan: T,
  supplied: string,
): T {
  if (supplied !== plan.guard.confirmation) {
    throw new Error("Antinuke action was not confirmed with the exact plan token.");
  }
  return plan;
}

export function acceptWebhookFirewallActions(
  actions: readonly WebhookFirewallAction[],
  confirmations: Readonly<Record<string, string>>,
): readonly WebhookFirewallAction[] {
  for (const action of actions) {
    if (confirmations[action.id] !== action.guard.confirmation) {
      throw new Error(`Webhook firewall action "${action.id}" requires exact confirmation.`);
    }
  }
  return [...actions];
}

function assertWindow(event: AntinukeEvent, windowMs: number): void {
  if (!Number.isFinite(event.occurredAt) || event.occurredAt < 0) {
    throw new Error("Antinuke event timestamp must be a non-negative finite number.");
  }
  if (!Number.isInteger(windowMs) || windowMs <= 0) {
    throw new Error("Antinuke window must be a positive integer.");
  }
}

function webhookAction(
  kind: WebhookFirewallAction["kind"],
  targetId: string,
  rollbackKind: "restore_message" | "restore_webhook",
): WebhookFirewallAction {
  const id = `webhook-firewall:${kind}:${targetId}`;
  return {
    id,
    kind,
    targetId,
    guard: {
      confirmationRequired: true,
      reversible: true,
      confirmation: `confirm:${id}`,
      rollback: { kind: rollbackKind, reference: targetId },
    },
  };
}

function compactSignature(value: string): string {
  let hash = 2_166_136_261;
  for (const char of value) {
    hash ^= char.codePointAt(0) ?? 0;
    hash = Math.imul(hash, 16_777_619);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}
