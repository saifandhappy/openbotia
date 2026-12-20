export type HoneypotAction = "ban" | "softban" | "kick" | "timeout";

export interface HoneypotConfiguration {
  readonly decoyChannelIds: ReadonlySet<string>;
  readonly exemptRoleIds: ReadonlySet<string>;
  readonly exemptMemberIds: ReadonlySet<string>;
  readonly action: HoneypotAction;
  readonly purgeWindowMs: number | null;
  readonly burstDetection: boolean;
}

export interface HoneypotMessage {
  readonly id: string;
  readonly channelId: string;
  readonly authorId: string;
  readonly authorRoleIds: readonly string[];
  readonly content: string;
  readonly attachmentUrls: readonly string[];
  readonly createdAt: number;
  readonly authorIsBot: boolean;
  readonly authorIsOwner: boolean;
  readonly authorIsAdministrator: boolean;
  readonly authorTopRolePosition: number;
  readonly botTopRolePosition: number;
}

export interface HoneypotIncident {
  readonly id: string;
  readonly messageId: string;
  readonly channelId: string;
  readonly authorId: string;
  readonly content: string;
  readonly attachmentUrls: readonly string[];
  readonly detectedAt: number;
  readonly signature: string;
  readonly punishmentBlockedByHierarchy: boolean;
}

export interface HoneypotActionPlan {
  readonly id: string;
  readonly kind: "delete_message" | "punish_member" | "purge_messages";
  readonly targetId: string;
  readonly action?: HoneypotAction;
  readonly purgeWindowMs?: number;
  readonly incident: HoneypotIncident;
  readonly guard: Readonly<{
    confirmationRequired: true;
    reversible: true;
    confirmation: `confirm:${string}`;
    rollback:
      | "recreate_message_from_archive"
      | "restore_purged_messages_from_archive"
      | "unban"
      | "invite_restore"
      | "remove_timeout";
  }>;
}

export interface HoneypotCleanupPlan {
  readonly id: string;
  readonly kind: "delete_exempt_message";
  readonly targetId: string;
  readonly archivedContent: string;
  readonly guard: Readonly<{
    confirmationRequired: true;
    reversible: true;
    confirmation: `confirm:${string}`;
    rollback: "recreate_message_from_archive";
  }>;
}

export type HoneypotDecision =
  | Readonly<{
      kind: "ignore";
      reason: "not_decoy" | "owner" | "administrator" | "bot" | "exempt";
      cleanup: readonly HoneypotCleanupPlan[];
    }>
  | Readonly<{
      kind: "incident";
      incident: HoneypotIncident;
      actions: readonly HoneypotActionPlan[];
    }>;

const rollback = {
  ban: "unban",
  softban: "unban",
  kick: "invite_restore",
  timeout: "remove_timeout",
} as const;

export function evaluateHoneypotMessage(
  message: HoneypotMessage,
  configuration: HoneypotConfiguration,
): HoneypotDecision {
  validateConfiguration(configuration);
  validateMessage(message);
  if (!configuration.decoyChannelIds.has(message.channelId)) {
    return { kind: "ignore", reason: "not_decoy", cleanup: [] };
  }
  if (message.authorIsOwner) return ignoredDecoy(message, "owner");
  if (message.authorIsAdministrator) return ignoredDecoy(message, "administrator");
  if (message.authorIsBot) return ignoredDecoy(message, "bot");
  if (
    configuration.exemptMemberIds.has(message.authorId) ||
    message.authorRoleIds.some((roleId) => configuration.exemptRoleIds.has(roleId))
  ) {
    return ignoredDecoy(message, "exempt");
  }

  const hierarchyBlocked = message.authorTopRolePosition >= message.botTopRolePosition;
  const incident: HoneypotIncident = {
    id: `honeypot:${message.id}`,
    messageId: message.id,
    channelId: message.channelId,
    authorId: message.authorId,
    content: message.content,
    attachmentUrls: [...message.attachmentUrls],
    detectedAt: message.createdAt,
    signature: messageSignature(message.content),
    punishmentBlockedByHierarchy: hierarchyBlocked,
  };
  const actions: HoneypotActionPlan[] = [messageDeletionPlan(incident, message.id)];
  if (!hierarchyBlocked) {
    actions.push(punishmentPlan(incident, configuration.action));
    if (configuration.purgeWindowMs !== null) {
      actions.push(purgePlan(incident, configuration.purgeWindowMs));
    }
  }
  return { kind: "incident", incident, actions };
}

export function acceptHoneypotActions(
  actions: readonly (HoneypotActionPlan | HoneypotCleanupPlan)[],
  confirmations: Readonly<Record<string, string>>,
): readonly (HoneypotActionPlan | HoneypotCleanupPlan)[] {
  for (const action of actions) {
    if (confirmations[action.id] !== action.guard.confirmation) {
      throw new Error(`Honeypot action "${action.id}" is missing its exact confirmation token.`);
    }
  }
  return [...actions];
}

export class MessageBurstTracker {
  readonly #signatures = new Map<string, Array<Readonly<{ channelId: string; at: number }>>>();
  readonly #windowMs: number;
  readonly #threshold: number;

  constructor(windowMs: number, threshold: number) {
    if (
      !Number.isInteger(windowMs) ||
      windowMs <= 0 ||
      !Number.isInteger(threshold) ||
      threshold < 2
    ) {
      throw new Error(
        "Burst window and threshold must be positive integers; threshold must be >= 2.",
      );
    }
    this.#windowMs = windowMs;
    this.#threshold = threshold;
  }

  record(message: Pick<HoneypotMessage, "content" | "channelId" | "createdAt">): {
    readonly signature: string;
    readonly count: number;
    readonly crossed: boolean;
  } {
    const signature = messageSignature(message.content);
    const cutoff = message.createdAt - this.#windowMs;
    const previous = (this.#signatures.get(signature) ?? []).filter((entry) => entry.at >= cutoff);
    previous.push({ channelId: message.channelId, at: message.createdAt });
    this.#signatures.set(signature, previous);
    const count = new Set(previous.map((entry) => entry.channelId)).size;
    return {
      signature,
      count,
      crossed: count >= this.#threshold,
    };
  }

  channelsForSameSignature(
    message: Pick<HoneypotMessage, "content" | "createdAt">,
  ): readonly string[] {
    const signature = messageSignature(message.content);
    const cutoff = message.createdAt - this.#windowMs;
    return [
      ...new Set(
        (this.#signatures.get(signature) ?? [])
          .filter((entry) => entry.at >= cutoff)
          .map((entry) => entry.channelId),
      ),
    ];
  }
}

export function messageSignature(content: string): string {
  const normalized = content.normalize("NFKC").trim().replace(/\s+/g, " ").toLocaleLowerCase();
  let hash = 2_166_136_261;
  for (const char of normalized) {
    hash ^= char.codePointAt(0) ?? 0;
    hash = Math.imul(hash, 16_777_619);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

function messageDeletionPlan(incident: HoneypotIncident, messageId: string): HoneypotActionPlan {
  const id = `${incident.id}:delete-message`;
  return {
    id,
    kind: "delete_message",
    targetId: messageId,
    incident,
    guard: {
      confirmationRequired: true,
      reversible: true,
      confirmation: `confirm:${id}`,
      rollback: "recreate_message_from_archive",
    },
  };
}

function ignoredDecoy(
  message: HoneypotMessage,
  reason: Extract<HoneypotDecision, { kind: "ignore" }>["reason"],
): Extract<HoneypotDecision, { kind: "ignore" }> {
  const id = `honeypot:${message.id}:delete-exempt`;
  return {
    kind: "ignore",
    reason,
    cleanup: [
      {
        id,
        kind: "delete_exempt_message",
        targetId: message.id,
        archivedContent: message.content,
        guard: {
          confirmationRequired: true,
          reversible: true,
          confirmation: `confirm:${id}`,
          rollback: "recreate_message_from_archive",
        },
      },
    ],
  };
}

function punishmentPlan(incident: HoneypotIncident, action: HoneypotAction): HoneypotActionPlan {
  const id = `${incident.id}:punish:${action}`;
  return {
    id,
    kind: "punish_member",
    targetId: incident.authorId,
    action,
    incident,
    guard: {
      confirmationRequired: true,
      reversible: true,
      confirmation: `confirm:${id}`,
      rollback: rollback[action],
    },
  };
}

function purgePlan(incident: HoneypotIncident, duration: number): HoneypotActionPlan {
  const id = `${incident.id}:purge`;
  return {
    id,
    kind: "purge_messages",
    targetId: incident.authorId,
    purgeWindowMs: duration,
    incident,
    guard: {
      confirmationRequired: true,
      reversible: true,
      confirmation: `confirm:${id}`,
      rollback: "restore_purged_messages_from_archive",
    },
  };
}

function validateConfiguration(configuration: HoneypotConfiguration): void {
  if (configuration.decoyChannelIds.size > 100) {
    throw new Error("A honeypot may contain at most 100 decoy channels.");
  }
  if (
    configuration.purgeWindowMs !== null &&
    (!Number.isInteger(configuration.purgeWindowMs) ||
      configuration.purgeWindowMs < 1_000 ||
      configuration.purgeWindowMs > 7 * 24 * 60 * 60 * 1_000)
  ) {
    throw new Error("Honeypot purge window must be between 1 second and 7 days.");
  }
}

function validateMessage(message: HoneypotMessage): void {
  if (
    !message.id ||
    !message.authorId ||
    !message.channelId ||
    !Number.isFinite(message.createdAt) ||
    message.createdAt < 0
  ) {
    throw new Error("Honeypot message identity or time is invalid.");
  }
  if (message.content.length > 10_000 || message.attachmentUrls.length > 20) {
    throw new Error("Honeypot incident content exceeds safe bounds.");
  }
}
