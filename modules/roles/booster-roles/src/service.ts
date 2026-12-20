import { assertRoleGrants, type RoleGrantReader } from "@openbotia/core";
import type { JobCoordinator, JsonObject, ScheduledJob } from "@openbotia/core";

export interface BoosterRoleTarget {
  botId: string;
  guildId: string;
}

export interface BoosterRoleConfiguration {
  enabled: boolean;
  maximumRoles: number;
  maximumShares: number;
  graceHours: number;
  baseRoleId: string | null;
  awardRoleId: string | null;
  blockedWords: readonly string[];
}

export const DEFAULT_BOOSTER_CONFIGURATION: BoosterRoleConfiguration = {
  enabled: false,
  maximumRoles: 50,
  maximumShares: 0,
  graceHours: 24,
  baseRoleId: null,
  awardRoleId: null,
  blockedWords: [],
};

export interface BoosterRole {
  id: string;
  botId: string;
  guildId: string;
  ownerId: string;
  roleId: string;
  name: string;
  colours: readonly string[];
  iconAsset: string | null;
  hoisted: boolean;
  shares: readonly string[];
  boostEndedAt: Date | null;
  graceEndsAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface BoosterRoleStore {
  roles(target: BoosterRoleTarget): Promise<readonly BoosterRole[]>;
  roleForOwner(target: BoosterRoleTarget, ownerId: string): Promise<BoosterRole | undefined>;
  roleById(target: BoosterRoleTarget, roleId: string): Promise<BoosterRole | undefined>;
  save(role: BoosterRole): Promise<void>;
  remove(target: BoosterRoleTarget, id: string): Promise<boolean>;
}

export interface BoosterRoleConfigurationAdapter {
  read(target: BoosterRoleTarget): Promise<BoosterRoleConfiguration>;
}

export interface BoosterRoleLimitAdapter {
  maximumRoles(target: BoosterRoleTarget): Promise<number>;
  maximumShares(target: BoosterRoleTarget): Promise<number>;
}

export interface BoosterRoleDiscordAdapter extends RoleGrantReader {
  isBoosting(target: BoosterRoleTarget, memberId: string): Promise<boolean>;
  roleCount(target: BoosterRoleTarget): Promise<number>;
  createCosmeticRole(
    target: BoosterRoleTarget,
    ownerId: string,
    name: string,
    colours: readonly string[],
    baseRoleId: string | null,
  ): Promise<string>;
  styleRole(
    target: BoosterRoleTarget,
    roleId: string,
    style: {
      name?: string;
      colours?: readonly string[];
      iconAsset?: string | null;
      hoisted?: boolean;
    },
  ): Promise<void>;
  resetPermissions(target: BoosterRoleTarget, roleId: string): Promise<void>;
  assignRole(
    target: BoosterRoleTarget,
    memberId: string,
    roleId: string,
    assigned: boolean,
  ): Promise<void>;
  deleteRole(target: BoosterRoleTarget, roleId: string): Promise<void>;
  validateAsset(target: BoosterRoleTarget, source: string): Promise<string>;
}

export class MemoryBoosterRoleStore implements BoosterRoleStore {
  private readonly records = new Map<string, BoosterRole>();

  async roles(target: BoosterRoleTarget): Promise<readonly BoosterRole[]> {
    return [...this.records.values()].filter(sameTarget(target)).map(cloneRole);
  }

  async roleForOwner(target: BoosterRoleTarget, ownerId: string): Promise<BoosterRole | undefined> {
    const role = [...this.records.values()].find(
      (candidate) => sameTarget(target)(candidate) && candidate.ownerId === ownerId,
    );
    return role ? cloneRole(role) : undefined;
  }

  async roleById(target: BoosterRoleTarget, roleId: string): Promise<BoosterRole | undefined> {
    const role = [...this.records.values()].find(
      (candidate) => sameTarget(target)(candidate) && candidate.roleId === roleId,
    );
    return role ? cloneRole(role) : undefined;
  }

  async save(role: BoosterRole): Promise<void> {
    this.records.set(role.id, cloneRole(role));
  }

  async remove(target: BoosterRoleTarget, id: string): Promise<boolean> {
    const role = this.records.get(id);
    return role && sameTarget(target)(role) ? this.records.delete(id) : false;
  }
}

export class BoosterRoleService {
  private readonly store: BoosterRoleStore;
  private readonly configuration: BoosterRoleConfigurationAdapter;
  private readonly limits: BoosterRoleLimitAdapter;
  private readonly discord: BoosterRoleDiscordAdapter;

  constructor(
    store: BoosterRoleStore,
    configuration: BoosterRoleConfigurationAdapter,
    limits: BoosterRoleLimitAdapter,
    discord: BoosterRoleDiscordAdapter,
  ) {
    this.store = store;
    this.configuration = configuration;
    this.limits = limits;
    this.discord = discord;
  }

  async create(
    target: BoosterRoleTarget,
    ownerId: string,
    nameInput: string,
    colourInput?: string,
  ): Promise<BoosterRole> {
    const configuration = await this.configuration.read(target);
    if (!configuration.enabled) {
      throw new Error("Booster roles are not enabled in this server.");
    }
    if (!(await this.discord.isBoosting(target, ownerId))) {
      throw new Error("Only current server boosters can create a personal role.");
    }
    if (await this.store.roleForOwner(target, ownerId)) {
      throw new Error("You already own a booster role.");
    }
    const roles = await this.store.roles(target);
    const configuredCap = Math.min(
      configuration.maximumRoles,
      await this.limits.maximumRoles(target),
    );
    if (roles.length >= configuredCap) {
      throw new Error("This server reached its booster-role cap.");
    }
    if ((await this.discord.roleCount(target)) >= 248) {
      throw new Error("The server is too close to Discord's 250-role limit.");
    }
    const name = this.validateName(nameInput, configuration.blockedWords);
    const colour = colourInput ? validateColour(colourInput) : null;
    const colours = colour ? [colour] : [];
    const roleId = await this.discord.createCosmeticRole(
      target,
      ownerId,
      name,
      colours,
      configuration.baseRoleId,
    );
    const role: BoosterRole = {
      id: crypto.randomUUID(),
      ...target,
      ownerId,
      roleId,
      name,
      colours,
      iconAsset: null,
      hoisted: false,
      shares: [],
      boostEndedAt: null,
      graceEndsAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    try {
      await assertRoleGrants(
        this.discord,
        target.guildId,
        ownerId,
        configuration.awardRoleId ? [roleId, configuration.awardRoleId] : [roleId],
      );
    } catch (error) {
      await this.discord.deleteRole(target, roleId);
      throw error;
    }
    await this.discord.resetPermissions(target, roleId);
    await this.discord.assignRole(target, ownerId, roleId, true);
    if (configuration.awardRoleId) {
      await this.discord.assignRole(target, ownerId, configuration.awardRoleId, true);
    }
    await this.store.save(role);
    return cloneRole(role);
  }

  async rename(
    target: BoosterRoleTarget,
    ownerId: string,
    nameInput: string,
  ): Promise<BoosterRole> {
    const role = await this.requireOwner(target, ownerId);
    const configuration = await this.configuration.read(target);
    const name = this.validateName(nameInput, configuration.blockedWords);
    await this.discord.styleRole(target, role.roleId, { name });
    role.name = name;
    role.updatedAt = new Date();
    await this.store.save(role);
    return cloneRole(role);
  }

  async colour(
    target: BoosterRoleTarget,
    ownerId: string,
    coloursInput: readonly string[],
  ): Promise<BoosterRole> {
    const role = await this.requireOwner(target, ownerId);
    if (coloursInput.length === 0 || coloursInput.length > 2) {
      throw new Error("Provide one colour, or two colours for a gradient.");
    }
    const colours = coloursInput.map(validateColour);
    await this.discord.styleRole(target, role.roleId, { colours });
    role.colours = colours;
    role.updatedAt = new Date();
    await this.store.save(role);
    return cloneRole(role);
  }

  async icon(
    target: BoosterRoleTarget,
    ownerId: string,
    source: string | null,
  ): Promise<BoosterRole> {
    const role = await this.requireOwner(target, ownerId);
    const iconAsset = source ? await this.discord.validateAsset(target, source) : null;
    await this.discord.styleRole(target, role.roleId, { iconAsset });
    role.iconAsset = iconAsset;
    role.updatedAt = new Date();
    await this.store.save(role);
    return cloneRole(role);
  }

  async share(target: BoosterRoleTarget, ownerId: string, memberId: string): Promise<BoosterRole> {
    const role = await this.requireOwner(target, ownerId);
    if (memberId === ownerId) {
      throw new Error("The owner already has their booster role.");
    }
    if (role.shares.includes(memberId)) {
      throw new Error("That member already has this shared role.");
    }
    const configuration = await this.configuration.read(target);
    const maximum = Math.min(configuration.maximumShares, await this.limits.maximumShares(target));
    if (role.shares.length >= maximum) {
      throw new Error("This booster role reached its share limit.");
    }
    await assertRoleGrants(this.discord, target.guildId, ownerId, [role.roleId]);
    await assertRoleGrants(this.discord, target.guildId, memberId, [role.roleId]);
    await this.discord.assignRole(target, memberId, role.roleId, true);
    role.shares = [...role.shares, memberId];
    role.updatedAt = new Date();
    await this.store.save(role);
    return cloneRole(role);
  }

  async unshare(
    target: BoosterRoleTarget,
    ownerId: string,
    memberId: string,
  ): Promise<BoosterRole> {
    const role = await this.requireOwner(target, ownerId);
    if (!role.shares.includes(memberId)) {
      throw new Error("That member does not have this shared role.");
    }
    await this.discord.assignRole(target, memberId, role.roleId, false);
    role.shares = role.shares.filter((member) => member !== memberId);
    role.updatedAt = new Date();
    await this.store.save(role);
    return cloneRole(role);
  }

  async deleteOwned(target: BoosterRoleTarget, ownerId: string): Promise<boolean> {
    return this.deleteRole(target, await this.requireOwner(target, ownerId));
  }

  async updateBoostState(
    target: BoosterRoleTarget,
    memberId: string,
    boosting: boolean,
    now = new Date(),
  ): Promise<BoosterRole | undefined> {
    const role = await this.store.roleForOwner(target, memberId);
    if (!role) {
      const configuration = await this.configuration.read(target);
      if (configuration.awardRoleId) {
        if (boosting)
          await assertRoleGrants(this.discord, target.guildId, memberId, [
            configuration.awardRoleId,
          ]);
        await this.discord.assignRole(target, memberId, configuration.awardRoleId, boosting);
      }
      return undefined;
    }
    const configuration = await this.configuration.read(target);
    if (boosting) {
      role.boostEndedAt = null;
      role.graceEndsAt = null;
      role.updatedAt = new Date(now);
      if (configuration.awardRoleId) {
        await assertRoleGrants(this.discord, target.guildId, memberId, [configuration.awardRoleId]);
        await this.discord.assignRole(target, memberId, configuration.awardRoleId, true);
      }
      await this.store.save(role);
    } else if (!role.boostEndedAt) {
      role.boostEndedAt = new Date(now);
      role.graceEndsAt = new Date(now.getTime() + configuration.graceHours * 3_600_000);
      role.updatedAt = new Date(now);
      if (configuration.awardRoleId) {
        await this.discord.assignRole(target, memberId, configuration.awardRoleId, false);
      }
      await this.store.save(role);
    }
    return cloneRole(role);
  }

  async cleanExpired(target: BoosterRoleTarget, now = new Date()): Promise<number> {
    let deleted = 0;
    for (const role of await this.store.roles(target)) {
      if (!role.graceEndsAt || role.graceEndsAt > now) {
        continue;
      }
      if (await this.discord.isBoosting(target, role.ownerId)) {
        await this.updateBoostState(target, role.ownerId, true, now);
        continue;
      }
      await this.deleteRole(target, role);
      deleted += 1;
    }
    return deleted;
  }

  async enforcePermissions(target: BoosterRoleTarget, roleId: string): Promise<boolean> {
    const role = await this.store.roleById(target, roleId);
    if (!role) {
      return false;
    }
    await this.discord.resetPermissions(target, roleId);
    return true;
  }

  async list(target: BoosterRoleTarget): Promise<readonly BoosterRole[]> {
    return this.store.roles(target);
  }

  private async deleteRole(target: BoosterRoleTarget, role: BoosterRole): Promise<boolean> {
    for (const memberId of role.shares) {
      await this.discord.assignRole(target, memberId, role.roleId, false);
    }
    await this.discord.assignRole(target, role.ownerId, role.roleId, false);
    await this.discord.deleteRole(target, role.roleId);
    return this.store.remove(target, role.id);
  }

  private validateName(nameInput: string, blockedWords: readonly string[]): string {
    const name = nameInput.trim();
    if (name.length === 0 || name.length > 100) {
      throw new Error("A booster role name must contain 1 to 100 characters.");
    }
    const lower = name.toLocaleLowerCase();
    if (blockedWords.some((word) => lower.includes(word.toLocaleLowerCase()))) {
      throw new Error("That booster role name contains a blocked word.");
    }
    return name;
  }

  private async requireOwner(target: BoosterRoleTarget, ownerId: string): Promise<BoosterRole> {
    const role = await this.store.roleForOwner(target, ownerId);
    if (!role) {
      throw new Error("You do not own a booster role.");
    }
    return role;
  }
}

export function registerBoosterRoleJobs(
  coordinator: JobCoordinator,
  service: BoosterRoleService,
): void {
  coordinator.register("booster-roles.grace-expiry", async (job: ScheduledJob) => {
    await service.cleanExpired(parseTarget(job.payload));
  });
}

function validateColour(value: string): string {
  const colour = value.trim().toLocaleLowerCase();
  if (!/^#[0-9a-f]{6}$/u.test(colour)) {
    throw new Error(`"${value}" is not a six-digit role colour.`);
  }
  return colour;
}

function parseTarget(payload: JsonObject): BoosterRoleTarget {
  if (typeof payload["botId"] !== "string" || typeof payload["guildId"] !== "string") {
    throw new Error("Booster-role job payload is invalid.");
  }
  return { botId: payload["botId"], guildId: payload["guildId"] };
}

function sameTarget<T extends BoosterRoleTarget>(
  target: BoosterRoleTarget,
): (candidate: T) => boolean {
  return (candidate) => candidate.botId === target.botId && candidate.guildId === target.guildId;
}

function cloneRole(role: BoosterRole): BoosterRole {
  return {
    ...role,
    colours: [...role.colours],
    shares: [...role.shares],
    boostEndedAt: role.boostEndedAt ? new Date(role.boostEndedAt) : null,
    graceEndsAt: role.graceEndsAt ? new Date(role.graceEndsAt) : null,
    createdAt: new Date(role.createdAt),
    updatedAt: new Date(role.updatedAt),
  };
}
