import type { ManualClock } from "./clock.js";
import { hasMockPermission } from "./model.js";
import type { MockDiscordModel, MockMessage } from "./model.js";

export interface RestCall {
  method: string;
  route: string;
  actorId: string;
  body?: unknown;
  at: string;
}

export class MockDiscordApiError extends Error {
  readonly status: number;
  readonly code: number;
  readonly retryAfter?: number;

  constructor(message: string, status: number, code: number, retryAfter?: number) {
    super(message);
    this.name = "MockDiscordApiError";
    this.status = status;
    this.code = code;
    if (retryAfter !== undefined) {
      this.retryAfter = retryAfter;
    }
  }
}

export class MockRest {
  readonly calls: RestCall[] = [];
  private messageSequence = 0;
  private webhookSequence = 0;
  private readonly model: MockDiscordModel;
  private readonly clock: ManualClock;

  constructor(model: MockDiscordModel, clock: ManualClock) {
    this.model = model;
    this.clock = clock;
  }

  async sendMessage(actorId: string, channelId: string, content: string): Promise<MockMessage> {
    this.record("POST", `/channels/${channelId}/messages`, actorId, { content });
    this.requireChannel(channelId);
    this.requirePermission(actorId, channelId, "send_messages");
    this.requireRateLimit(channelId);
    if (!content.trim() || content.length > 2_000) {
      throw new MockDiscordApiError("Invalid Form Body", 400, 50_035);
    }
    const message = {
      id: `message-${++this.messageSequence}`,
      channelId,
      authorId: actorId,
      content,
    };
    this.model.messages.set(message.id, message);
    return message;
  }

  async editRole(actorId: string, targetId: string, roleId: string, add: boolean): Promise<void> {
    this.record(
      "PUT",
      `/guilds/${this.model.guildId}/members/${targetId}/roles/${roleId}`,
      actorId,
    );
    this.requirePermission(actorId, undefined, "manage_roles");
    const target = this.model.members.get(targetId);
    const role = this.model.roles.get(roleId);
    if (!target || !role) {
      throw new MockDiscordApiError("Unknown member or role", 404, 10_007);
    }
    if (targetId === this.model.ownerId || target.owner) {
      throw new MockDiscordApiError("Missing Permissions", 403, 50_013);
    }
    const callerTop = this.model.highestRole(actorId)?.position ?? -1;
    const botTop = this.model.highestRole(this.model.botId)?.position ?? -1;
    const targetTop = this.model.highestRole(targetId)?.position ?? -1;
    if (
      role.managed ||
      role.position >= botTop ||
      role.position >= callerTop ||
      targetTop >= botTop
    ) {
      throw new MockDiscordApiError("Missing Permissions", 403, 50_013);
    }
    const roleIds = new Set(target.roleIds);
    if (add) {
      roleIds.add(roleId);
    } else {
      roleIds.delete(roleId);
    }
    this.model.members.set(targetId, { ...target, roleIds: [...roleIds] });
  }

  async createWebhook(actorId: string, channelId: string, name: string): Promise<string> {
    this.record("POST", `/channels/${channelId}/webhooks`, actorId, { name });
    this.requireChannel(channelId);
    this.requirePermission(actorId, channelId, "manage_webhooks");
    const channel = this.model.channels.get(channelId);
    if (!channel) {
      throw new MockDiscordApiError("Unknown Channel", 404, 10_003);
    }
    if (channel.webhookIds.length >= 15) {
      throw new MockDiscordApiError("Maximum number of webhooks reached", 400, 30_007);
    }
    const id = `webhook-${++this.webhookSequence}`;
    channel.webhookIds.push(id);
    return id;
  }

  async deleteWebhook(actorId: string, webhookId: string): Promise<void> {
    this.record("DELETE", `/webhooks/${webhookId}`, actorId);
    let found = false;
    for (const channel of this.model.channels.values()) {
      const index = channel.webhookIds.indexOf(webhookId);
      if (index >= 0) {
        this.requirePermission(actorId, channel.id, "manage_webhooks");
        channel.webhookIds.splice(index, 1);
        found = true;
        break;
      }
    }
    if (!found) {
      throw new MockDiscordApiError("Unknown Webhook", 404, 10_015);
    }
  }

  private requireChannel(channelId: string) {
    const channel = this.model.channels.get(channelId);
    if (!channel) {
      throw new MockDiscordApiError("Unknown Channel", 404, 10_003);
    }
    return channel;
  }

  private requirePermission(
    actorId: string,
    channelId: string | undefined,
    permission: string,
  ): void {
    if (!hasMockPermission(this.model.permissionsFor(actorId, channelId), permission)) {
      throw new MockDiscordApiError("Missing Permissions", 403, 50_013);
    }
  }

  private requireRateLimit(channelId: string): void {
    const channel = this.model.channels.get(channelId);
    const until = channel?.rateLimitedUntil ?? 0;
    if (until > this.clock.now().getTime()) {
      throw new MockDiscordApiError(
        "You are being rate limited.",
        429,
        0,
        (until - this.clock.now().getTime()) / 1_000,
      );
    }
  }

  private record(method: string, route: string, actorId: string, body?: unknown): void {
    this.calls.push({
      method,
      route,
      actorId,
      ...(body !== undefined ? { body } : {}),
      at: this.clock.now().toISOString(),
    });
  }
}
