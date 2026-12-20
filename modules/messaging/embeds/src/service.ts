import { renderScript, validateScript } from "@openbotia/scripting";
import type { RenderedMessage, ScriptContext } from "@openbotia/scripting";

export interface SavedEmbed {
  botId: string;
  guildId: string;
  name: string;
  script: string;
  creatorId: string;
  version: number;
  updatedAt: Date;
  createdAt: Date;
}

export interface PostedEmbedCopy {
  botId: string;
  guildId: string;
  savedName: string;
  channelId: string;
  messageId: string;
  version: number;
}

export interface EmbedEditHistory {
  botId: string;
  guildId: string;
  channelId: string;
  messageId: string;
  script: string;
  editedAt: Date;
}

export interface EmbedRepository {
  list(botId: string, guildId: string): Promise<readonly SavedEmbed[]>;
  get(botId: string, guildId: string, name: string): Promise<SavedEmbed | undefined>;
  save(embed: SavedEmbed): Promise<void>;
  remove(botId: string, guildId: string, name: string): Promise<void>;
  recordCopy(copy: PostedEmbedCopy): Promise<void>;
  copies(botId: string, guildId: string, savedName: string): Promise<readonly PostedEmbedCopy[]>;
  recordHistory(history: EmbedEditHistory): Promise<void>;
}

export interface MentionPolicy {
  allowEveryone: boolean;
  allowRoles: boolean;
  permittedRoleIds?: readonly string[];
}

export interface EmbedGateway {
  send(channelId: string, message: RenderedMessage, policy: MentionPolicy): Promise<string>;
  edit(
    channelId: string,
    messageId: string,
    message: RenderedMessage,
    policy: MentionPolicy,
  ): Promise<void>;
  isBotMessage(channelId: string, messageId: string, botId: string): Promise<boolean>;
  scriptFromMessage?(channelId: string, messageId: string): Promise<string>;
  messageScript?(channelId: string, messageId: string): Promise<string | undefined>;
}

export interface EmbedRenderContext {
  actorId: string;
  actorName?: string;
  guildId: string;
  guildName?: string;
}

export function validateSavedEmbedName(name: string): string {
  const normalized = name.trim().toLocaleLowerCase();
  if (!/^[a-z0-9][a-z0-9_-]{0,31}$/u.test(normalized)) {
    throw new Error(
      "Saved embed names must be 1-32 lowercase letters, numbers, dashes or underscores.",
    );
  }
  return normalized;
}

export function assertSafeMentions(script: string, policy: MentionPolicy): void {
  if (!policy.allowEveryone && /@everyone|@here/u.test(script)) {
    throw new Error("This message contains @everyone or @here, which this caller may not mention.");
  }
  const roleMentions = [...script.matchAll(/<@&(\d+)>/gu)].map((match) => match[1] ?? "");
  if (roleMentions.length === 0) return;
  if (!policy.allowRoles) throw new Error("Role mentions are disabled for this message.");
  if (
    policy.permittedRoleIds &&
    roleMentions.some((roleId) => !policy.permittedRoleIds?.includes(roleId))
  ) {
    throw new Error("This caller may not mention one or more roles in the script.");
  }
}

export function renderEmbedScript(script: string, context: EmbedRenderContext): RenderedMessage {
  const result = validateScript(script);
  if (!result.valid) {
    throw new Error(result.issues.map((issue) => `${issue.part}: ${issue.message}`).join("; "));
  }
  return renderScript(script, {
    variables: {
      "user.id": context.actorId,
      "user.mention": `<@${context.actorId}>`,
      "user.name": context.actorName ?? "member",
      "guild.id": context.guildId,
      "guild.name": context.guildName ?? "server",
    },
  } satisfies ScriptContext);
}

export class EmbedService {
  private readonly repository: EmbedRepository;
  private readonly gateway: EmbedGateway;
  private readonly maximumSaved: number;
  private readonly now: () => Date;

  constructor(
    repository: EmbedRepository,
    gateway: EmbedGateway,
    maximumSaved = 100,
    now: () => Date = () => new Date(),
  ) {
    this.repository = repository;
    this.gateway = gateway;
    this.maximumSaved = maximumSaved;
    this.now = now;
  }

  validate(
    script: string,
    policy: MentionPolicy = defaultMentionPolicy,
  ): ReturnType<typeof validateScript> {
    assertSafeMentions(script, policy);
    return validateScript(script);
  }

  async save(
    botId: string,
    guildId: string,
    nameInput: string,
    script: string,
    creatorId: string,
    policy: MentionPolicy,
  ): Promise<SavedEmbed> {
    const name = validateSavedEmbedName(nameInput);
    assertSafeMentions(script, policy);
    const validation = validateScript(script);
    if (!validation.valid) {
      throw new Error(
        validation.issues.map((issue) => `${issue.part}: ${issue.message}`).join("; "),
      );
    }
    const existing = await this.repository.get(botId, guildId, name);
    const all = await this.repository.list(botId, guildId);
    if (!existing && all.length >= this.maximumSaved) {
      throw new Error(`This server may save at most ${this.maximumSaved} embeds.`);
    }
    const record: SavedEmbed = {
      botId,
      guildId,
      name,
      script,
      creatorId,
      version: (existing?.version ?? 0) + 1,
      updatedAt: this.now(),
      createdAt: existing?.createdAt ?? this.now(),
    };
    await this.repository.save(record);
    return structuredClone(record);
  }

  async list(botId: string, guildId: string): Promise<readonly SavedEmbed[]> {
    return this.repository.list(botId, guildId);
  }

  async view(botId: string, guildId: string, nameInput: string): Promise<SavedEmbed> {
    const name = validateSavedEmbedName(nameInput);
    const saved = await this.repository.get(botId, guildId, name);
    if (!saved) throw new Error(`Saved embed "${name}" was not found.`);
    return saved;
  }

  async send(
    channelId: string,
    script: string,
    context: EmbedRenderContext,
    policy: MentionPolicy,
  ): Promise<string> {
    assertSafeMentions(script, policy);
    return this.gateway.send(channelId, renderEmbedScript(script, context), policy);
  }

  async post(
    botId: string,
    guildId: string,
    nameInput: string,
    channelId: string,
    context: EmbedRenderContext,
    policy: MentionPolicy,
  ): Promise<string> {
    const saved = await this.view(botId, guildId, nameInput);
    assertSafeMentions(saved.script, policy);
    const messageId = await this.gateway.send(
      channelId,
      renderEmbedScript(saved.script, context),
      policy,
    );
    await this.repository.recordCopy({
      botId,
      guildId,
      savedName: saved.name,
      channelId,
      messageId,
      version: saved.version,
    });
    return messageId;
  }

  async edit(
    botId: string,
    guildId: string,
    channelId: string,
    messageId: string,
    script: string,
    context: EmbedRenderContext,
    policy: MentionPolicy,
  ): Promise<void> {
    if (!(await this.gateway.isBotMessage(channelId, messageId, botId))) {
      throw new Error("Only messages owned by this bot can be edited.");
    }
    assertSafeMentions(script, policy);
    const oldScript =
      (await this.gateway.messageScript?.(channelId, messageId)) ?? "Original script unavailable.";
    await this.gateway.edit(channelId, messageId, renderEmbedScript(script, context), policy);
    await this.repository.recordHistory({
      botId,
      guildId,
      channelId,
      messageId,
      script: oldScript,
      editedAt: this.now(),
    });
  }

  async copy(channelId: string, messageId: string): Promise<string> {
    const operation = this.gateway.scriptFromMessage ?? this.gateway.messageScript;
    if (!operation) {
      throw new Error(
        "Copying messages is unavailable because no Discord message-to-script adapter is configured.",
      );
    }
    const script = await operation.call(this.gateway, channelId, messageId);
    if (!script) throw new Error("That message has no content that can be copied.");
    const validation = validateScript(script);
    if (!validation.valid) {
      throw new Error(
        validation.issues.map((issue) => `${issue.part}: ${issue.message}`).join("; "),
      );
    }
    return script;
  }

  async sync(
    botId: string,
    guildId: string,
    nameInput: string,
    context: EmbedRenderContext,
    policy: MentionPolicy,
  ): Promise<number> {
    const saved = await this.view(botId, guildId, nameInput);
    assertSafeMentions(saved.script, policy);
    const rendered = renderEmbedScript(saved.script, context);
    let updated = 0;
    for (const copy of await this.repository.copies(botId, guildId, saved.name)) {
      if (copy.version === saved.version) continue;
      if (!(await this.gateway.isBotMessage(copy.channelId, copy.messageId, botId))) continue;
      await this.gateway.edit(copy.channelId, copy.messageId, rendered, policy);
      await this.repository.recordCopy({ ...copy, version: saved.version });
      updated += 1;
    }
    return updated;
  }
}

const defaultMentionPolicy: MentionPolicy = {
  allowEveryone: false,
  allowRoles: false,
};

export class MemoryEmbedRepository implements EmbedRepository {
  private readonly saved = new Map<string, SavedEmbed>();
  private readonly posted = new Map<string, PostedEmbedCopy>();
  private readonly histories: EmbedEditHistory[] = [];

  async list(botId: string, guildId: string): Promise<readonly SavedEmbed[]> {
    return structuredClone(
      [...this.saved.values()].filter(
        (embed) => embed.botId === botId && embed.guildId === guildId,
      ),
    );
  }

  async get(botId: string, guildId: string, name: string): Promise<SavedEmbed | undefined> {
    const value = this.saved.get(`${botId}:${guildId}:${name}`);
    return value ? structuredClone(value) : undefined;
  }

  async save(embed: SavedEmbed): Promise<void> {
    this.saved.set(`${embed.botId}:${embed.guildId}:${embed.name}`, structuredClone(embed));
  }

  async remove(botId: string, guildId: string, name: string): Promise<void> {
    this.saved.delete(`${botId}:${guildId}:${name}`);
  }

  async recordCopy(copy: PostedEmbedCopy): Promise<void> {
    this.posted.set(
      `${copy.botId}:${copy.guildId}:${copy.channelId}:${copy.messageId}`,
      structuredClone(copy),
    );
  }

  async copies(
    botId: string,
    guildId: string,
    savedName: string,
  ): Promise<readonly PostedEmbedCopy[]> {
    return structuredClone(
      [...this.posted.values()].filter(
        (copy) => copy.botId === botId && copy.guildId === guildId && copy.savedName === savedName,
      ),
    );
  }

  async recordHistory(history: EmbedEditHistory): Promise<void> {
    this.histories.push(structuredClone(history));
  }
}
