import { and, eq } from "drizzle-orm";

import type { OpenBotiaDatabase } from "./database.js";
import { bots, guilds } from "./schema.js";

export interface BotIdentity {
  id: string;
  applicationId: string;
  name: string;
}

export class IdentityRepository {
  private readonly db: OpenBotiaDatabase;

  constructor(db: OpenBotiaDatabase) {
    this.db = db;
  }

  async ensureBot(applicationId: string, name: string): Promise<BotIdentity> {
    const [identity] = await this.db
      .insert(bots)
      .values({ applicationId: BigInt(applicationId), name })
      .onConflictDoUpdate({
        target: bots.applicationId,
        set: { name },
      })
      .returning();
    if (!identity) {
      throw new Error("The bot identity could not be created.");
    }
    return {
      id: identity.id,
      applicationId: identity.applicationId.toString(),
      name: identity.name,
    };
  }

  async touchGuild(botId: string, guildId: string): Promise<void> {
    await this.db
      .insert(guilds)
      .values({ botId, guildId: BigInt(guildId) })
      .onConflictDoUpdate({
        target: [guilds.botId, guilds.guildId],
        set: { leftAt: null },
      });
  }

  async markGuildLeft(botId: string, guildId: string): Promise<void> {
    await this.db
      .update(guilds)
      .set({ leftAt: new Date() })
      .where(and(eq(guilds.botId, botId), eq(guilds.guildId, BigInt(guildId))));
  }
}
