import { assertRoleGrants, type RoleGrantReader } from "@openbotia/core";
import type { JobCoordinator, JsonObject, ScheduledJob } from "@openbotia/core";

export interface RolePanelTarget {
  botId: string;
  guildId: string;
}

export type RoleMode = "normal" | "unique" | "verify" | "drop" | "reversed";
export type RoleBindingKind = "reaction" | "button" | "menu";
export type RoleBindingStatus = "active" | "paused";

export interface RoleBinding {
  id: string;
  botId: string;
  guildId: string;
  channelId: string;
  messageId: string;
  roleId: string;
  kind: RoleBindingKind;
  triggerKey: string;
  componentId: string | null;
  label: string | null;
  emoji: string | null;
  mode: RoleMode;
  status: RoleBindingStatus;
  pausedReason: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface RoleGate {
  requiredRoleIds: readonly string[];
  deniedRoleIds: readonly string[];
  minimumSelections?: number;
  maximumSelections?: number;
}

export interface RolePanelStore {
  bindings(target: RolePanelTarget): Promise<readonly RoleBinding[]>;
  bindingsForMessage(target: RolePanelTarget, messageId: string): Promise<readonly RoleBinding[]>;
  bindingByTrigger(
    target: RolePanelTarget,
    messageId: string,
    kind: RoleBindingKind,
    trigger: string,
  ): Promise<RoleBinding | undefined>;
  bindingByComponent(
    target: RolePanelTarget,
    componentId: string,
  ): Promise<RoleBinding | undefined>;
  saveBinding(binding: RoleBinding): Promise<void>;
  removeBinding(target: RolePanelTarget, id: string): Promise<boolean>;
  clearMessage(target: RolePanelTarget, messageId: string): Promise<number>;
  mode(target: RolePanelTarget, messageId: string): Promise<RoleMode | undefined>;
  setMode(target: RolePanelTarget, messageId: string, mode: RoleMode): Promise<void>;
  gate(target: RolePanelTarget, messageId: string): Promise<RoleGate | undefined>;
  setGate(target: RolePanelTarget, messageId: string, gate: RoleGate | undefined): Promise<void>;
}

export interface RolePanelLimitAdapter {
  maximumReactionBindings(target: RolePanelTarget): Promise<number>;
  maximumComponentBindings(target: RolePanelTarget): Promise<number>;
}

export interface RolePanelDiscordAdapter extends RoleGrantReader {
  validateSelfAssignableRole(target: RolePanelTarget, roleId: string): Promise<void>;
  memberRoleIds(target: RolePanelTarget, memberId: string): Promise<readonly string[]>;
  passedScreening(target: RolePanelTarget, memberId: string): Promise<boolean>;
  applyRoles(
    target: RolePanelTarget,
    memberId: string,
    add: readonly string[],
    remove: readonly string[],
  ): Promise<void>;
  addBotReaction(
    target: RolePanelTarget,
    channelId: string,
    messageId: string,
    emoji: string,
  ): Promise<void>;
  removeMemberReaction(
    target: RolePanelTarget,
    channelId: string,
    messageId: string,
    emoji: string,
    memberId: string,
  ): Promise<void>;
  attachButton(target: RolePanelTarget, binding: RoleBinding): Promise<void>;
  refreshMenu(
    target: RolePanelTarget,
    messageId: string,
    bindings: readonly RoleBinding[],
  ): Promise<void>;
}

export interface RoleReactionEvent {
  memberId: string;
  channelId: string;
  messageId: string;
  emoji: string;
  added: boolean;
}

export interface RoleComponentEvent {
  memberId: string;
  componentId: string;
}

export interface RoleMenuEvent {
  memberId: string;
  messageId: string;
  selectedRoleIds: readonly string[];
}

export class MemoryRolePanelStore implements RolePanelStore {
  private readonly records = new Map<string, RoleBinding>();
  private readonly modes = new Map<string, RoleMode>();
  private readonly gates = new Map<string, RoleGate>();

  async bindings(target: RolePanelTarget): Promise<readonly RoleBinding[]> {
    return [...this.records.values()].filter(sameTarget(target)).map(cloneBinding);
  }

  async bindingsForMessage(
    target: RolePanelTarget,
    messageId: string,
  ): Promise<readonly RoleBinding[]> {
    return (await this.bindings(target)).filter((binding) => binding.messageId === messageId);
  }

  async bindingByTrigger(
    target: RolePanelTarget,
    messageId: string,
    kind: RoleBindingKind,
    trigger: string,
  ): Promise<RoleBinding | undefined> {
    const binding = (await this.bindings(target)).find(
      (candidate) =>
        candidate.messageId === messageId &&
        candidate.kind === kind &&
        candidate.triggerKey === trigger,
    );
    return binding ? cloneBinding(binding) : undefined;
  }

  async bindingByComponent(
    target: RolePanelTarget,
    componentId: string,
  ): Promise<RoleBinding | undefined> {
    const binding = (await this.bindings(target)).find(
      (candidate) => candidate.componentId === componentId,
    );
    return binding ? cloneBinding(binding) : undefined;
  }

  async saveBinding(binding: RoleBinding): Promise<void> {
    this.records.set(binding.id, cloneBinding(binding));
  }

  async removeBinding(target: RolePanelTarget, id: string): Promise<boolean> {
    const binding = this.records.get(id);
    return binding && sameTarget(target)(binding) ? this.records.delete(id) : false;
  }

  async clearMessage(target: RolePanelTarget, messageId: string): Promise<number> {
    let removed = 0;
    for (const [id, binding] of this.records) {
      if (sameTarget(target)(binding) && binding.messageId === messageId) {
        this.records.delete(id);
        removed += 1;
      }
    }
    this.modes.delete(`${targetKey(target)}:${messageId}`);
    this.gates.delete(`${targetKey(target)}:${messageId}`);
    return removed;
  }

  async mode(target: RolePanelTarget, messageId: string): Promise<RoleMode | undefined> {
    return this.modes.get(`${targetKey(target)}:${messageId}`);
  }

  async setMode(target: RolePanelTarget, messageId: string, mode: RoleMode): Promise<void> {
    this.modes.set(`${targetKey(target)}:${messageId}`, mode);
  }

  async gate(target: RolePanelTarget, messageId: string): Promise<RoleGate | undefined> {
    const gate = this.gates.get(`${targetKey(target)}:${messageId}`);
    return gate ? cloneGate(gate) : undefined;
  }

  async setGate(
    target: RolePanelTarget,
    messageId: string,
    gate: RoleGate | undefined,
  ): Promise<void> {
    const key = `${targetKey(target)}:${messageId}`;
    if (gate) {
      this.gates.set(key, cloneGate(gate));
    } else {
      this.gates.delete(key);
    }
  }
}

export class RolePanelService {
  private readonly store: RolePanelStore;
  private readonly discord: RolePanelDiscordAdapter;
  private readonly limits: RolePanelLimitAdapter;

  constructor(
    store: RolePanelStore,
    discord: RolePanelDiscordAdapter,
    limits: RolePanelLimitAdapter,
  ) {
    this.store = store;
    this.discord = discord;
    this.limits = limits;
  }

  async addReaction(
    target: RolePanelTarget,
    input: {
      channelId: string;
      messageId: string;
      emoji: string;
      roleId: string;
    },
  ): Promise<RoleBinding> {
    await this.discord.validateSelfAssignableRole(target, input.roleId);
    const messageBindings = await this.store.bindingsForMessage(target, input.messageId);
    if (messageBindings.filter((binding) => binding.kind === "reaction").length >= 20) {
      throw new Error("A Discord message may have at most 20 role reactions.");
    }
    const existing = await this.store.bindingByTrigger(
      target,
      input.messageId,
      "reaction",
      input.emoji,
    );
    if (existing) {
      throw new Error("That emoji is already bound on this message.");
    }
    const allReactionBindings = (await this.store.bindings(target)).filter(
      (binding) => binding.kind === "reaction",
    );
    const limit = await this.limits.maximumReactionBindings(target);
    const binding: RoleBinding = {
      id: crypto.randomUUID(),
      ...target,
      ...input,
      kind: "reaction",
      triggerKey: input.emoji,
      componentId: null,
      label: null,
      mode: (await this.store.mode(target, input.messageId)) ?? "normal",
      status:
        allReactionBindings.filter((entry) => entry.status === "active").length >= limit
          ? "paused"
          : "active",
      pausedReason:
        allReactionBindings.filter((entry) => entry.status === "active").length >= limit
          ? "entitlement limit"
          : null,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    await this.store.saveBinding(binding);
    if (binding.status === "active") {
      await this.discord.addBotReaction(target, input.channelId, input.messageId, input.emoji);
    }
    return cloneBinding(binding);
  }

  async addButton(
    target: RolePanelTarget,
    input: {
      channelId: string;
      messageId: string;
      roleId: string;
      label: string;
      emoji?: string;
    },
  ): Promise<RoleBinding> {
    await this.discord.validateSelfAssignableRole(target, input.roleId);
    const bindings = await this.store.bindingsForMessage(target, input.messageId);
    if (bindings.filter((binding) => binding.kind === "button").length >= 25) {
      throw new Error("A message may have at most 25 role buttons.");
    }
    const componentId = `role-button:${crypto.randomUUID()}`;
    const global = (await this.store.bindings(target)).filter(
      (binding) => binding.kind !== "reaction" && binding.status === "active",
    ).length;
    const binding: RoleBinding = {
      id: crypto.randomUUID(),
      ...target,
      channelId: input.channelId,
      messageId: input.messageId,
      roleId: input.roleId,
      kind: "button",
      triggerKey: componentId,
      componentId,
      label: validateLabel(input.label),
      emoji: input.emoji ?? null,
      mode: "normal",
      status: global >= (await this.limits.maximumComponentBindings(target)) ? "paused" : "active",
      pausedReason:
        global >= (await this.limits.maximumComponentBindings(target)) ? "entitlement limit" : null,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    await this.store.saveBinding(binding);
    if (binding.status === "active") {
      await this.discord.attachButton(target, binding);
    }
    return cloneBinding(binding);
  }

  async addMenuOption(
    target: RolePanelTarget,
    input: {
      channelId: string;
      messageId: string;
      roleId: string;
      label: string;
      description?: string;
    },
  ): Promise<RoleBinding> {
    await this.discord.validateSelfAssignableRole(target, input.roleId);
    const existing = await this.store.bindingsForMessage(target, input.messageId);
    if (existing.filter((binding) => binding.kind === "menu").length >= 25) {
      throw new Error("A role menu may have at most 25 options.");
    }
    const binding: RoleBinding = {
      id: crypto.randomUUID(),
      ...target,
      channelId: input.channelId,
      messageId: input.messageId,
      roleId: input.roleId,
      kind: "menu",
      triggerKey: input.roleId,
      componentId: `role-menu:${input.messageId}`,
      label: `${validateLabel(input.label)}${
        input.description ? ` — ${input.description.slice(0, 80)}` : ""
      }`,
      emoji: null,
      mode: "normal",
      status:
        (await this.store.bindings(target)).filter(
          (candidate) => candidate.kind !== "reaction" && candidate.status === "active",
        ).length >= (await this.limits.maximumComponentBindings(target))
          ? "paused"
          : "active",
      pausedReason: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    if (binding.status === "paused") {
      binding.pausedReason = "entitlement limit";
    }
    await this.store.saveBinding(binding);
    await this.discord.refreshMenu(target, input.messageId, [...existing, binding]);
    return cloneBinding(binding);
  }

  async setMode(target: RolePanelTarget, messageId: string, mode: RoleMode): Promise<void> {
    if (!["normal", "unique", "verify", "drop", "reversed"].includes(mode)) {
      throw new Error("Unknown reaction-role mode.");
    }
    await this.store.setMode(target, messageId, mode);
    for (const binding of await this.store.bindingsForMessage(target, messageId)) {
      binding.mode = mode;
      binding.updatedAt = new Date();
      await this.store.saveBinding(binding);
    }
  }

  async setGate(target: RolePanelTarget, messageId: string, gate: RoleGate): Promise<void> {
    if (gate.requiredRoleIds.some((role) => gate.deniedRoleIds.includes(role))) {
      throw new Error("A role cannot be both required and denied.");
    }
    await this.store.setGate(target, messageId, cloneGate(gate));
  }

  async handleReaction(
    target: RolePanelTarget,
    event: RoleReactionEvent,
  ): Promise<{ add: readonly string[]; remove: readonly string[] }> {
    const binding = await this.store.bindingByTrigger(
      target,
      event.messageId,
      "reaction",
      event.emoji,
    );
    if (!binding || binding.status === "paused") {
      return { add: [], remove: [] };
    }
    const roles = await this.memberRolesAfterGate(target, event.memberId, event.messageId);
    const changes = roleChanges(
      binding,
      roles,
      event.added,
      await this.store.bindingsForMessage(target, event.messageId),
    );
    await this.applyRoles(target, event.memberId, changes.add, changes.remove);
    if (binding.mode === "unique" && event.added) {
      for (const other of (await this.store.bindingsForMessage(target, event.messageId)).filter(
        (candidate) =>
          candidate.kind === "reaction" &&
          candidate.id !== binding.id &&
          roles.includes(candidate.roleId),
      )) {
        if (other.emoji) {
          await this.discord.removeMemberReaction(
            target,
            event.channelId,
            event.messageId,
            other.emoji,
            event.memberId,
          );
        }
      }
    }
    return changes;
  }

  async handleButton(
    target: RolePanelTarget,
    event: RoleComponentEvent,
  ): Promise<{ add: readonly string[]; remove: readonly string[] }> {
    const binding = await this.store.bindingByComponent(target, event.componentId);
    if (!binding || binding.status === "paused") {
      return { add: [], remove: [] };
    }
    const current = await this.memberRolesAfterGate(target, event.memberId, binding.messageId);
    const assigned = current.includes(binding.roleId);
    const changes = assigned
      ? { add: [], remove: [binding.roleId] }
      : { add: [binding.roleId], remove: [] };
    await this.applyRoles(target, event.memberId, changes.add, changes.remove);
    return changes;
  }

  async handleMenu(
    target: RolePanelTarget,
    event: RoleMenuEvent,
  ): Promise<{ add: readonly string[]; remove: readonly string[] }> {
    const bindings = (await this.store.bindingsForMessage(target, event.messageId)).filter(
      (binding) => binding.kind === "menu" && binding.status === "active",
    );
    const current = await this.memberRolesAfterGate(target, event.memberId, event.messageId);
    const available = new Set(bindings.map((binding) => binding.roleId));
    const selected = [...new Set(event.selectedRoleIds)].filter((role) => available.has(role));
    const gate = await this.store.gate(target, event.messageId);
    const minimum = gate?.minimumSelections ?? 0;
    const maximum = gate?.maximumSelections ?? selected.length;
    if (selected.length < minimum || selected.length > maximum) {
      throw new Error(`Select between ${minimum} and ${maximum} options.`);
    }
    const add = selected.filter((role) => !current.includes(role));
    const remove = bindings
      .map((binding) => binding.roleId)
      .filter((role) => current.includes(role) && !selected.includes(role));
    await this.applyRoles(target, event.memberId, add, remove);
    return { add, remove };
  }

  async pauseRoleBindings(
    target: RolePanelTarget,
    roleId: string,
    reason: string,
  ): Promise<number> {
    let changed = 0;
    for (const binding of await this.store.bindings(target)) {
      if (binding.roleId !== roleId || binding.status === "paused") {
        continue;
      }
      binding.status = "paused";
      binding.pausedReason = reason.slice(0, 500);
      binding.updatedAt = new Date();
      await this.store.saveBinding(binding);
      changed += 1;
    }
    return changed;
  }

  async remove(target: RolePanelTarget, id: string): Promise<boolean> {
    return this.store.removeBinding(target, id);
  }

  async clearMessage(target: RolePanelTarget, messageId: string): Promise<number> {
    return this.store.clearMessage(target, messageId);
  }

  async list(target: RolePanelTarget): Promise<readonly RoleBinding[]> {
    return this.store.bindings(target);
  }

  private async applyRoles(
    target: RolePanelTarget,
    memberId: string,
    add: readonly string[],
    remove: readonly string[],
  ) {
    for (const id of add) await this.discord.validateSelfAssignableRole(target, id);
    await assertRoleGrants(this.discord, target.guildId, memberId, add);
    await this.discord.applyRoles(target, memberId, add, remove);
  }

  private async memberRolesAfterGate(
    target: RolePanelTarget,
    memberId: string,
    messageId: string,
  ): Promise<readonly string[]> {
    if (!(await this.discord.passedScreening(target, memberId))) {
      throw new Error("Complete server membership screening before selecting roles.");
    }
    const roles = await this.discord.memberRoleIds(target, memberId);
    const gate = await this.store.gate(target, messageId);
    if (
      gate?.requiredRoleIds.some((role) => !roles.includes(role)) ||
      gate?.deniedRoleIds.some((role) => roles.includes(role))
    ) {
      throw new Error("You do not meet this role panel's requirements.");
    }
    return roles;
  }
}

export function registerRolePanelJobs(
  coordinator: JobCoordinator,
  service: RolePanelService,
): void {
  coordinator.register("role-panels.respect-limits", async (job: ScheduledJob) => {
    const target = parseTarget(job.payload);
    void target;
    await service.list(target);
  });
}

function roleChanges(
  binding: RoleBinding,
  currentRoles: readonly string[],
  added: boolean,
  allBindings: readonly RoleBinding[],
): { add: readonly string[]; remove: readonly string[] } {
  const hasRole = currentRoles.includes(binding.roleId);
  if (binding.mode === "verify") {
    return { add: added && !hasRole ? [binding.roleId] : [], remove: [] };
  }
  if (binding.mode === "drop") {
    return { add: [], remove: added && hasRole ? [binding.roleId] : [] };
  }
  if (binding.mode === "reversed") {
    return added
      ? { add: [], remove: hasRole ? [binding.roleId] : [] }
      : { add: !hasRole ? [binding.roleId] : [], remove: [] };
  }
  if (binding.mode === "unique" && added) {
    const otherRoles = allBindings
      .filter((candidate) => candidate.id !== binding.id && candidate.kind === "reaction")
      .map((candidate) => candidate.roleId)
      .filter((role) => currentRoles.includes(role));
    return {
      add: hasRole ? [] : [binding.roleId],
      remove: otherRoles,
    };
  }
  return added
    ? { add: hasRole ? [] : [binding.roleId], remove: [] }
    : { add: [], remove: hasRole ? [binding.roleId] : [] };
}

function validateLabel(input: string): string {
  const label = input.trim();
  if (label.length === 0 || label.length > 80) {
    throw new Error("A role component label must contain 1 to 80 characters.");
  }
  return label;
}

function parseTarget(payload: JsonObject): RolePanelTarget {
  if (typeof payload["botId"] !== "string" || typeof payload["guildId"] !== "string") {
    throw new Error("Role-panel job payload is invalid.");
  }
  return { botId: payload["botId"], guildId: payload["guildId"] };
}

function targetKey(target: RolePanelTarget): string {
  return `${target.botId}:${target.guildId}`;
}

function sameTarget<T extends RolePanelTarget>(target: RolePanelTarget): (candidate: T) => boolean {
  return (candidate) => candidate.botId === target.botId && candidate.guildId === target.guildId;
}

function cloneBinding(binding: RoleBinding): RoleBinding {
  return {
    ...binding,
    createdAt: new Date(binding.createdAt),
    updatedAt: new Date(binding.updatedAt),
  };
}

function cloneGate(gate: RoleGate): RoleGate {
  return {
    requiredRoleIds: [...gate.requiredRoleIds],
    deniedRoleIds: [...gate.deniedRoleIds],
    ...(gate.minimumSelections !== undefined ? { minimumSelections: gate.minimumSelections } : {}),
    ...(gate.maximumSelections !== undefined ? { maximumSelections: gate.maximumSelections } : {}),
  };
}
