import { TenantScopedMemory, assertSameTenant } from "@openbotia/ai";
import type { AiTenantIdentity } from "@openbotia/ai";

export interface PersonaProfile {
  readonly tenant: AiTenantIdentity;
  readonly nickname?: string;
  readonly avatarAssetId?: string;
  readonly bannerAssetId?: string;
  readonly bio?: string;
  readonly nameFont: "default" | "serif" | "monospace";
  readonly nameEffect: "none" | "glow";
  readonly colours: readonly [string, string];
  readonly theme: string;
  readonly tone: "neutral" | "friendly" | "terse";
}

export interface PersonaBatchResult {
  readonly batchId: string;
  readonly tenant: AiTenantIdentity;
  readonly profile: PersonaProfile;
}

export interface PersonaProfileApplier {
  apply(profile: PersonaProfile, actorId: string, batchId: string): Promise<void>;
}

export class PersonaPolicyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PersonaPolicyError";
  }
}

const HEX_COLOUR = /^#[0-9a-f]{6}$/i;

export function validatePersonaProfile(
  profile: PersonaProfile,
  staffNames: readonly string[],
  protectedNames: readonly string[] = ["discord", "discord staff", "openbotia"],
): PersonaProfile {
  if (profile.nickname !== undefined) {
    const nickname = profile.nickname.normalize("NFKC").trim();
    if (nickname.length > 32) {
      throw new PersonaPolicyError("The bot nickname cannot exceed 32 characters.");
    }
    const normalized = nickname.toLocaleLowerCase("en-US");
    if (
      [...staffNames, ...protectedNames].some(
        (name) => name.normalize("NFKC").trim().toLocaleLowerCase("en-US") === normalized,
      )
    ) {
      throw new PersonaPolicyError("That bot nickname is protected.");
    }
  }
  if (profile.bio !== undefined && profile.bio.length > 190) {
    throw new PersonaPolicyError("The bot bio cannot exceed 190 characters.");
  }
  if (!profile.colours.every((colour) => HEX_COLOUR.test(colour))) {
    throw new PersonaPolicyError("Persona colours must use six-digit hex values.");
  }
  return structuredClone(profile);
}

export class PersonaService {
  private readonly profiles = new TenantScopedMemory<PersonaProfile>();
  private readonly applier: PersonaProfileApplier | undefined;

  constructor(applier?: PersonaProfileApplier) {
    this.applier = applier;
  }

  async apply(
    tenant: AiTenantIdentity,
    profile: PersonaProfile,
    actorId: string,
    staffNames: readonly string[],
  ): Promise<PersonaBatchResult> {
    assertSameTenant(tenant, profile.tenant);
    const validated = validatePersonaProfile(profile, staffNames);
    const batchId = crypto.randomUUID();
    await this.applier?.apply(validated, actorId, batchId);
    this.profiles.set(tenant, "active", validated);
    return { batchId, tenant: { ...tenant }, profile: validated };
  }

  async reset(tenant: AiTenantIdentity, actorId: string): Promise<void> {
    const reset: PersonaProfile = {
      tenant: { ...tenant },
      nameFont: "default",
      nameEffect: "none",
      colours: ["#5865F2", "#FFFFFF"],
      theme: "default",
      tone: "neutral",
    };
    await this.applier?.apply(reset, actorId, crypto.randomUUID());
    this.profiles.set(tenant, "active", reset);
  }

  async current(tenant: AiTenantIdentity): Promise<PersonaProfile | undefined> {
    return this.profiles.get(tenant, "active");
  }
}
