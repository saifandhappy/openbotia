import type { JobCoordinator, JsonObject, ScheduledJob } from "@openbotia/core";

export type PersonaName = "neutral" | "friendly" | "minimal";
export type ReplyTone = "neutral" | "friendly" | "terse";

export interface ReplyTheme {
  success: string;
  warning: string;
  error: string;
  neutral: string;
  embeds: boolean;
  showAuthor: boolean;
}

export interface ProfileState {
  botId: string;
  guildId: string;
  nickname: string | null;
  avatarAsset: string | null;
  bannerAsset: string | null;
  bio: string;
  font: string;
  effect: string;
  colours: readonly string[];
  theme: ReplyTheme;
  tone: ReplyTone;
  persona: PersonaName;
  updatedAt: Date;
}

export interface CustomizationTarget {
  botId: string;
  guildId: string;
}

export interface CustomizationStore {
  get(target: CustomizationTarget): Promise<ProfileState | undefined>;
  save(state: ProfileState): Promise<void>;
}

export interface ProfileAdapter {
  apply(target: CustomizationTarget, state: ProfileState): Promise<readonly string[]>;
  reset(target: CustomizationTarget): Promise<void>;
  validateAsset(
    target: CustomizationTarget,
    kind: "avatar" | "banner",
    source: string,
  ): Promise<string>;
}

export interface CustomizationEntitlementAdapter {
  allowed(target: CustomizationTarget, key: string): Promise<boolean>;
}

export interface CustomizationAuditAdapter {
  record(
    target: CustomizationTarget,
    actorId: string,
    action: string,
    before: ProfileState,
    after: ProfileState,
  ): Promise<void>;
}

export const CUSTOMIZATION_DEFAULT_THEME: ReplyTheme = {
  success: "#57f287",
  warning: "#fee75c",
  error: "#ed4245",
  neutral: "#5865f2",
  embeds: true,
  showAuthor: true,
};

export const PERSONA_PRESETS: Readonly<Record<PersonaName, Pick<ProfileState, "theme" | "tone">>> =
  {
    neutral: { theme: CUSTOMIZATION_DEFAULT_THEME, tone: "neutral" },
    friendly: {
      theme: {
        ...CUSTOMIZATION_DEFAULT_THEME,
        success: "#3ba55d",
        neutral: "#9b84ee",
      },
      tone: "friendly",
    },
    minimal: {
      theme: {
        ...CUSTOMIZATION_DEFAULT_THEME,
        embeds: false,
        showAuthor: false,
      },
      tone: "terse",
    },
  };

const PROTECTED_NAMES = new Set([
  "discord",
  "discordsupport",
  "discordstaff",
  "system",
  "official",
]);

export class MemoryCustomizationStore implements CustomizationStore {
  private readonly records = new Map<string, ProfileState>();

  async get(target: CustomizationTarget): Promise<ProfileState | undefined> {
    const record = this.records.get(key(target));
    return record ? clone(record) : undefined;
  }

  async save(state: ProfileState): Promise<void> {
    this.records.set(key(state), clone(state));
  }
}

export class CustomizationService {
  private readonly store: CustomizationStore;
  private readonly profile: ProfileAdapter;
  private readonly entitlements: CustomizationEntitlementAdapter;
  private readonly audit: CustomizationAuditAdapter | undefined;

  constructor(
    store: CustomizationStore,
    profile: ProfileAdapter,
    entitlements: CustomizationEntitlementAdapter,
    audit?: CustomizationAuditAdapter,
  ) {
    this.store = store;
    this.profile = profile;
    this.entitlements = entitlements;
    this.audit = audit;
  }

  async view(target: CustomizationTarget): Promise<ProfileState> {
    return this.load(target);
  }

  async setNickname(
    target: CustomizationTarget,
    actorId: string,
    nickname: string,
  ): Promise<ProfileState> {
    await this.requireProfileEntitlement(target);
    const normalized = nickname.trim();
    if (normalized.length === 0 || normalized.length > 32) {
      throw new Error("A nickname must contain between 1 and 32 characters.");
    }
    const protectedKey = normalized.toLocaleLowerCase().replace(/[^a-z0-9]/gu, "");
    if (PROTECTED_NAMES.has(protectedKey)) {
      throw new Error("That nickname is reserved and cannot be used.");
    }
    return this.commit(target, actorId, "nickname", { nickname: normalized });
  }

  async setBio(target: CustomizationTarget, actorId: string, bio: string): Promise<ProfileState> {
    await this.requireProfileEntitlement(target);
    if (bio.length > 190) {
      throw new Error("A bot bio may not exceed 190 characters.");
    }
    return this.commit(target, actorId, "bio", { bio: bio.trim() });
  }

  async setAsset(
    target: CustomizationTarget,
    actorId: string,
    kind: "avatar" | "banner",
    source: string,
  ): Promise<ProfileState> {
    await this.requireProfileEntitlement(target);
    const asset = await this.profile.validateAsset(target, kind, source);
    return this.commit(
      target,
      actorId,
      kind,
      kind === "avatar" ? { avatarAsset: asset } : { bannerAsset: asset },
    );
  }

  async setTheme(
    target: CustomizationTarget,
    actorId: string,
    theme: Partial<ReplyTheme>,
  ): Promise<ProfileState> {
    if (!(await this.entitlements.allowed(target, "customize.theme.enabled"))) {
      throw new Error("Custom reply themes are not available for this server.");
    }
    const state = await this.load(target);
    const merged: ReplyTheme = { ...state.theme, ...theme };
    for (const color of [merged.success, merged.warning, merged.error, merged.neutral]) {
      if (!/^#[0-9a-f]{6}$/iu.test(color)) {
        throw new Error(`"${color}" is not a six-digit hex colour.`);
      }
    }
    return this.commit(target, actorId, "theme", { theme: merged, persona: "neutral" });
  }

  async applyPersona(
    target: CustomizationTarget,
    actorId: string,
    name: string,
  ): Promise<ProfileState> {
    await this.requireProfileEntitlement(target);
    if (!(await this.entitlements.allowed(target, "customize.theme.enabled"))) {
      throw new Error("Custom reply themes are not available for this server.");
    }
    if (!isPersonaName(name)) {
      throw new Error(`Unknown persona "${name}".`);
    }
    const preset = PERSONA_PRESETS[name];
    return this.commit(target, actorId, `persona:${name}`, {
      persona: name,
      theme: structuredClone(preset.theme),
      tone: preset.tone,
    });
  }

  async reset(target: CustomizationTarget, actorId: string): Promise<ProfileState> {
    const before = await this.load(target);
    const after = defaultState(target);
    await this.profile.reset(target);
    await this.store.save(after);
    await this.audit?.record(target, actorId, "reset", before, after);
    return clone(after);
  }

  async reconcileEntitlement(
    target: CustomizationTarget,
    actorId = "system",
  ): Promise<ProfileState> {
    const allowed =
      (await this.entitlements.allowed(target, "customize.profile.enabled")) &&
      (await this.entitlements.allowed(target, "customize.theme.enabled"));
    if (allowed) {
      return this.load(target);
    }
    return this.reset(target, actorId);
  }

  private async commit(
    target: CustomizationTarget,
    actorId: string,
    action: string,
    patch: Partial<Omit<ProfileState, "botId" | "guildId" | "updatedAt">>,
  ): Promise<ProfileState> {
    const before = await this.load(target);
    const after: ProfileState = { ...before, ...patch, updatedAt: new Date() };
    const unsupported = await this.profile.apply(target, after);
    if (unsupported.length > 0) {
      throw new Error(
        `Discord does not support these bot profile fields here: ${unsupported.join(", ")}.`,
      );
    }
    await this.store.save(after);
    await this.audit?.record(target, actorId, action, before, after);
    return clone(after);
  }

  private async requireProfileEntitlement(target: CustomizationTarget): Promise<void> {
    if (!(await this.entitlements.allowed(target, "customize.profile.enabled"))) {
      throw new Error("Per-server bot profiles are not available for this server.");
    }
  }

  private async load(target: CustomizationTarget): Promise<ProfileState> {
    return clone((await this.store.get(target)) ?? defaultState(target));
  }
}

export function registerCustomizationJobs(
  coordinator: JobCoordinator,
  service: CustomizationService,
): void {
  coordinator.register("customization.entitlement-reconcile", async (job: ScheduledJob) => {
    const target = parseJobTarget(job.payload);
    await service.reconcileEntitlement(target);
  });
}

export function defaultState(target: CustomizationTarget): ProfileState {
  return {
    botId: target.botId,
    guildId: target.guildId,
    nickname: null,
    avatarAsset: null,
    bannerAsset: null,
    bio: "",
    font: "default",
    effect: "none",
    colours: [],
    theme: structuredClone(CUSTOMIZATION_DEFAULT_THEME),
    tone: "neutral",
    persona: "neutral",
    updatedAt: new Date(0),
  };
}

function isPersonaName(value: string): value is PersonaName {
  return value === "neutral" || value === "friendly" || value === "minimal";
}

function parseJobTarget(payload: JsonObject): CustomizationTarget {
  if (typeof payload["botId"] !== "string" || typeof payload["guildId"] !== "string") {
    throw new Error("Customization job payload is invalid.");
  }
  return { botId: payload["botId"], guildId: payload["guildId"] };
}

function key(target: CustomizationTarget): string {
  return `${target.botId}:${target.guildId}`;
}

function clone(state: ProfileState): ProfileState {
  return {
    ...state,
    colours: [...state.colours],
    theme: { ...state.theme },
    updatedAt: new Date(state.updatedAt),
  };
}
