import type { ZodType } from "zod";

import type { AssistantProposalChange, AiTenantIdentity } from "@openbotia/ai";
import type {
  AuditEntry,
  JsonValue,
  SettingChangeContext,
  SettingsActor,
  SettingsTarget,
} from "@openbotia/core";

export interface AssistantSettingDefinition {
  readonly key: string;
  readonly feature: string;
  readonly schema: ZodType;
  readonly permission?: string;
}

export interface AssistantSettingsBackend {
  definition(key: string): AssistantSettingDefinition | undefined;
  get(target: SettingsTarget, key: string): Promise<JsonValue>;
  canWrite(
    definition: AssistantSettingDefinition,
    target: SettingsTarget,
    actor: SettingsActor,
  ): Promise<boolean>;
  set(
    target: SettingsTarget,
    key: string,
    value: JsonValue,
    context: SettingChangeContext,
  ): Promise<AuditEntry>;
}

export interface AssistantProposalItem {
  readonly change: AssistantProposalChange;
  readonly before?: JsonValue;
  readonly after?: JsonValue;
  readonly secondConfirmation: boolean;
}

export interface PendingAssistantProposal {
  readonly id: string;
  readonly tenant: AiTenantIdentity;
  readonly actorId: string;
  readonly summary: string;
  readonly items: readonly AssistantProposalItem[];
  readonly createdAt: string;
  readonly expiresAt: string;
}

export type AssistantProposalResponse =
  | {
      readonly state: "proposal";
      readonly proposal: PendingAssistantProposal;
    }
  | {
      readonly state: "question";
      readonly message: string;
    }
  | {
      readonly state: "refusal";
      readonly message: string;
    };

export interface AssistantProposalStore {
  put(proposal: PendingAssistantProposal): Promise<void>;
  get(tenant: AiTenantIdentity, id: string): Promise<PendingAssistantProposal | undefined>;
  delete(tenant: AiTenantIdentity, id: string): Promise<void>;
}

export interface AssistantAskSource {
  readonly id: string;
  readonly title: string;
  readonly text: string;
}

export interface AssistantAskResponse {
  readonly answer: string;
  readonly sourceIds: readonly string[];
  readonly refusal: boolean;
}

export interface AssistantWorkflowBackend {
  validate(workflow: Extract<AssistantProposalChange, { kind: "workflow" }>): boolean;
  apply(
    tenant: AiTenantIdentity,
    actor: SettingsActor,
    workflow: Extract<AssistantProposalChange, { kind: "workflow" }>,
    batchId: string,
  ): Promise<void>;
}
