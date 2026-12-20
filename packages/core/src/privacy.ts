import type { JsonObject, JsonValue } from "./json.js";
import type { ModuleDataDeclaration, ModuleManifest } from "./manifest.js";

export interface PrivacySubject {
  botId: string;
  guildId?: string;
  userId?: string;
}

export interface PrivacyExportRecord {
  moduleId: string;
  declaration?: ModuleDataDeclaration;
  data: JsonValue;
}

export interface PrivacyExportDocument extends JsonObject {
  version: 1;
  generatedAt: string;
  subject: JsonObject;
  modules: JsonValue[];
}

export interface PrivacyAdapter {
  export(subject: PrivacySubject): Promise<JsonValue>;
  erase(subject: PrivacySubject): Promise<PrivacyErasureResult>;
}

export interface PrivacyErasureResult {
  deleted: number;
  anonymized: number;
  retained: number;
  notes?: readonly string[];
}

interface RegisteredPrivacyModule {
  manifest: ModuleManifest;
  adapter?: PrivacyAdapter;
}

export class PrivacyCoordinator {
  private readonly modules = new Map<string, RegisteredPrivacyModule>();

  registerModule(manifest: ModuleManifest, adapter?: PrivacyAdapter): this {
    if (this.modules.has(manifest.id)) {
      throw new Error(`Privacy module "${manifest.id}" is already registered.`);
    }
    this.modules.set(manifest.id, adapter ? { manifest, adapter } : { manifest });
    return this;
  }

  registerModules(
    manifests: Iterable<ModuleManifest>,
    adapters: Readonly<Record<string, PrivacyAdapter>> = {},
  ): this {
    for (const manifest of manifests) {
      const adapter = adapters[manifest.id];
      this.registerModule(manifest, adapter);
    }
    return this;
  }

  declarations(subject: PrivacySubject): readonly ModuleDataDeclaration[] {
    return [...this.modules.values()]
      .flatMap(({ manifest }) => manifest.data ?? [])
      .filter((declaration) =>
        subject.userId
          ? declaration.scope === "user" || declaration.scope === "both"
          : declaration.scope === "guild" || declaration.scope === "both",
      );
  }

  async export(subject: PrivacySubject, now = new Date()): Promise<PrivacyExportDocument> {
    const modules: PrivacyExportRecord[] = [];
    for (const { manifest, adapter } of this.modules.values()) {
      if (!adapter) {
        continue;
      }
      const data = await adapter.export(subject);
      modules.push({
        moduleId: manifest.id,
        ...(manifest.data?.[0] !== undefined ? { declaration: manifest.data[0] } : {}),
        data,
      });
    }
    return {
      version: 1,
      generatedAt: now.toISOString(),
      subject: toSubjectJson(subject),
      modules: modules.map((record) => record as unknown as JsonValue),
    };
  }

  async erase(subject: PrivacySubject): Promise<Readonly<Record<string, PrivacyErasureResult>>> {
    const result: Record<string, PrivacyErasureResult> = {};
    for (const { manifest, adapter } of this.modules.values()) {
      if (!adapter) {
        result[manifest.id] = {
          deleted: 0,
          anonymized: 0,
          retained: (manifest.data ?? []).length,
          notes: ["No erasure adapter is registered."],
        };
        continue;
      }
      result[manifest.id] = await adapter.erase(subject);
    }
    return result;
  }
}

function toSubjectJson(subject: PrivacySubject): JsonObject {
  return {
    botId: subject.botId,
    ...(subject.guildId !== undefined ? { guildId: subject.guildId } : {}),
    ...(subject.userId !== undefined ? { userId: subject.userId } : {}),
  };
}
