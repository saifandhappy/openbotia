import { MockDiscordModel } from "./model.js";

export interface HarnessScenario {
  model: MockDiscordModel;
  everyoneRoleId: string;
  actorRoleId: string;
  targetRoleId: string;
  botRoleId: string;
  channelId: string;
}

export function createHierarchyScenario(): HarnessScenario {
  const model = new MockDiscordModel();
  const everyone = {
    id: "role-everyone",
    name: "@everyone",
    position: 0,
    permissions: new Set(["view_channel", "send_messages"]),
  };
  const target = {
    id: "role-target",
    name: "Member",
    position: 1,
    permissions: new Set<string>(),
  };
  const actor = {
    id: "role-actor",
    name: "Moderator",
    position: 3,
    permissions: new Set(["ban_members", "manage_roles", "manage_webhooks"]),
  };
  const bot = {
    id: "role-bot",
    name: "OpenBotia",
    position: 5,
    managed: true,
    permissions: new Set(["administrator", "manage_webhooks", "manage_roles"]),
  };
  model
    .addRole(everyone)
    .addRole(target)
    .addRole(actor)
    .addRole(bot)
    .addMember({
      id: model.ownerId,
      roleIds: [everyone.id],
      owner: true,
    })
    .addMember({
      id: "actor-1",
      roleIds: [everyone.id, actor.id],
    })
    .addMember({
      id: "target-1",
      roleIds: [everyone.id, target.id],
    })
    .addMember({
      id: model.botId,
      roleIds: [everyone.id, bot.id],
      bot: true,
    })
    .addChannel({
      id: "channel-1",
      guildId: model.guildId,
      type: "text",
      name: "general",
      webhookIds: [],
    });

  return {
    model,
    everyoneRoleId: everyone.id,
    actorRoleId: actor.id,
    targetRoleId: target.id,
    botRoleId: bot.id,
    channelId: "channel-1",
  };
}
