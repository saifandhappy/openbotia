import type { JsonValue, ModuleManifest, SettingDefinition, SettingsTarget } from "@openbotia/core";

export interface ConfigureFeature {
  id: string;
  name: string;
  description: string;
  enabled: boolean;
  settings: readonly SettingDefinition[];
}

export interface ConfigureChange {
  actorId: string;
  source: string;
  batchId?: string;
}

export interface ConfigureAdapter {
  manifests(): readonly ModuleManifest[];
  isEnabled(target: SettingsTarget, moduleId: string): Promise<boolean>;
  setEnabled(
    target: SettingsTarget,
    moduleId: string,
    enabled: boolean,
    change: ConfigureChange,
  ): Promise<void>;
  read(target: SettingsTarget, key: string): Promise<JsonValue>;
  write(
    target: SettingsTarget,
    key: string,
    value: JsonValue,
    change: ConfigureChange,
  ): Promise<void>;
  translate(text: { key: string; fallback: string }): string;
}

export interface ConfigureCard {
  id: string;
  botId: string;
  guildId: string;
  ownerId: string;
  moduleId: string;
  section: string | undefined;
  openedAt: Date;
  expiresAt: Date;
}

export interface ConfigureSettingView {
  key: string;
  label: string;
  value: JsonValue;
  type: string;
  sensitive: boolean;
}

export interface ConfigureInteraction {
  customId: string;
  actorId: string;
  value?: string;
}

export class ConfigureService {
  private readonly cards = new Map<string, ConfigureCard>();
  private readonly adapter: ConfigureAdapter;
  private readonly cardLifetimeMs: number;

  constructor(adapter: ConfigureAdapter, cardLifetimeMs = 15 * 60_000) {
    this.adapter = adapter;
    this.cardLifetimeMs = cardLifetimeMs;
  }

  async listFeatures(target: SettingsTarget): Promise<readonly ConfigureFeature[]> {
    return Promise.all(
      this.adapter.manifests().map(async (manifest) => ({
        id: manifest.id,
        name: this.adapter.translate(manifest.name),
        description: this.adapter.translate(manifest.description),
        enabled: await this.adapter.isEnabled(target, manifest.id),
        settings: manifest.settings ?? [],
      })),
    );
  }

  async search(
    target: SettingsTarget,
    query: string,
  ): Promise<readonly { moduleId: string; key: string; label: string }[]> {
    const needle = query.trim().toLocaleLowerCase();
    if (needle.length === 0) {
      return [];
    }
    return this.adapter
      .manifests()
      .flatMap((manifest) =>
        (manifest.settings ?? [])
          .filter(
            (setting) =>
              setting.key.toLocaleLowerCase().includes(needle) ||
              this.adapter.translate(setting.label).toLocaleLowerCase().includes(needle),
          )
          .map((setting) => ({
            moduleId: manifest.id,
            key: setting.key,
            label: this.adapter.translate(setting.label),
          })),
      )
      .sort((left, right) => left.key.localeCompare(right.key));
  }

  open(
    target: SettingsTarget,
    ownerId: string,
    moduleId: string,
    section?: string,
    now = new Date(),
  ): ConfigureCard {
    const manifest = this.findManifest(moduleId);
    if ((manifest.settings?.length ?? 0) === 0) {
      throw new Error(`Module "${moduleId}" has no settings.`);
    }
    const card: ConfigureCard = {
      id: crypto.randomUUID(),
      botId: target.botId,
      guildId: target.guildId,
      ownerId,
      moduleId,
      section,
      openedAt: new Date(now),
      expiresAt: new Date(now.getTime() + this.cardLifetimeMs),
    };
    this.cards.set(card.id, card);
    return structuredClone(card);
  }

  async values(cardId: string, actorId: string): Promise<readonly ConfigureSettingView[]> {
    const card = this.requireActiveCard(cardId, actorId);
    const manifest = this.findManifest(card.moduleId);
    const settings = (manifest.settings ?? []).filter(
      (setting) =>
        card.section === undefined || setting.key.startsWith(`${card.moduleId}.${card.section}`),
    );
    return Promise.all(
      settings.map(async (setting) => {
        const value = await this.adapter.read(this.target(card), setting.key);
        return {
          key: setting.key,
          label: this.adapter.translate(setting.label),
          value: setting.sensitive ? "••••••••" : value,
          type: setting.type,
          sensitive: setting.sensitive === true,
        };
      }),
    );
  }

  async change(
    cardId: string,
    actorId: string,
    key: string,
    value: JsonValue,
    now = new Date(),
  ): Promise<void> {
    const card = this.requireActiveCard(cardId, actorId, now);
    const definition = (this.findManifest(card.moduleId).settings ?? []).find(
      (setting) => setting.key === key,
    );
    if (!definition) {
      throw new Error(`Setting "${key}" does not belong to ${card.moduleId}.`);
    }
    await this.adapter.write(this.target(card), key, value, {
      actorId,
      source: "configure panel",
    });
    card.expiresAt = new Date(now.getTime() + this.cardLifetimeMs);
  }

  async reset(cardId: string, actorId: string, now = new Date()): Promise<number> {
    const card = this.requireActiveCard(cardId, actorId, now);
    const settings = this.findManifest(card.moduleId).settings ?? [];
    const batchId = crypto.randomUUID();
    for (const setting of settings) {
      await this.adapter.write(this.target(card), setting.key, setting.defaultValue, {
        actorId,
        source: "configure panel reset",
        batchId,
      });
    }
    return settings.length;
  }

  async export(cardId: string, actorId: string): Promise<Readonly<Record<string, JsonValue>>> {
    const card = this.requireActiveCard(cardId, actorId);
    const output: Record<string, JsonValue> = {};
    for (const setting of this.findManifest(card.moduleId).settings ?? []) {
      output[setting.key] = await this.adapter.read(this.target(card), setting.key);
    }
    return output;
  }

  async setModuleEnabled(
    target: SettingsTarget,
    actorId: string,
    moduleId: string,
    enabled: boolean,
  ): Promise<void> {
    this.findManifest(moduleId);
    await this.adapter.setEnabled(target, moduleId, enabled, {
      actorId,
      source: "configure panel",
    });
  }

  async handleInteraction(
    target: SettingsTarget,
    interaction: ConfigureInteraction,
  ): Promise<boolean> {
    const [prefix, action, cardId, encodedKey] = interaction.customId.split(":", 4);
    if (prefix !== "configure" || !action || !cardId) {
      return false;
    }
    if (action === "toggle") {
      if (!encodedKey) {
        return true;
      }
      const card = this.requireActiveCard(cardId, interaction.actorId);
      const setting = (this.findManifest(card.moduleId).settings ?? []).find(
        (candidate) => candidate.key === decodeURIComponent(encodedKey),
      );
      if (!setting || setting.schema.safeParse(true).success === false) {
        throw new Error("This setting is not a boolean toggle.");
      }
      const current = await this.adapter.read(target, setting.key);
      await this.change(cardId, interaction.actorId, setting.key, !(current === true));
    } else if (action === "set" && encodedKey && interaction.value !== undefined) {
      await this.change(
        cardId,
        interaction.actorId,
        decodeURIComponent(encodedKey),
        interaction.value,
      );
    } else if (action === "reset") {
      await this.reset(cardId, interaction.actorId);
    } else {
      throw new Error(`Unknown configure action "${action}".`);
    }
    return true;
  }

  expire(now = new Date()): number {
    let expired = 0;
    for (const [id, card] of this.cards) {
      if (card.expiresAt <= now) {
        this.cards.delete(id);
        expired += 1;
      }
    }
    return expired;
  }

  private requireActiveCard(cardId: string, actorId: string, now = new Date()): ConfigureCard {
    const card = this.cards.get(cardId);
    if (!card) {
      throw new Error("This configure card expired. Open a new one.");
    }
    if (card.ownerId !== actorId) {
      throw new Error("Open your own configure card to use these controls.");
    }
    if (card.expiresAt <= now) {
      this.cards.delete(cardId);
      throw new Error("This configure card expired. Open a new one.");
    }
    return card;
  }

  private findManifest(moduleId: string): ModuleManifest {
    const manifest = this.adapter.manifests().find((candidate) => candidate.id === moduleId);
    if (!manifest) {
      throw new Error(`Unknown module "${moduleId}".`);
    }
    return manifest;
  }

  private target(card: ConfigureCard): SettingsTarget {
    return { botId: card.botId, guildId: card.guildId };
  }
}
