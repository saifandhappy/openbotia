import { and, eq, gt, isNull, or } from "drizzle-orm";

import type { EntitlementGrant, EntitlementGrantStore, EntitlementSubject } from "@openbotia/core";

import type { OpenBotiaDatabase } from "./database.js";
import { entitlementGrants } from "./schema.js";

export class PostgresEntitlementGrantStore implements EntitlementGrantStore {
  private readonly db: OpenBotiaDatabase;

  constructor(db: OpenBotiaDatabase) {
    this.db = db;
  }

  async resolve(
    subject: EntitlementSubject,
    now = new Date(),
  ): Promise<EntitlementGrant | undefined> {
    const candidates = subjectParts(subject);
    for (const candidate of candidates) {
      const [row] = await this.db
        .select()
        .from(entitlementGrants)
        .where(
          and(
            eq(entitlementGrants.botId, subject.botId),
            eq(entitlementGrants.subjectKind, candidate.kind),
            eq(entitlementGrants.subjectId, candidate.id),
            or(isNull(entitlementGrants.expiresAt), gt(entitlementGrants.expiresAt, now)),
          ),
        )
        .limit(1);
      if (row) {
        return {
          subject,
          tierId: row.tierId,
          source: row.source,
          createdAt: row.createdAt.toISOString(),
          ...(row.expiresAt ? { expiresAt: row.expiresAt.toISOString() } : {}),
        };
      }
    }
    return undefined;
  }

  async grant(grant: EntitlementGrant): Promise<void> {
    const candidate = subjectParts(grant.subject)[0];
    if (!candidate) {
      throw new Error("An entitlement grant needs a guild or user subject.");
    }
    await this.db
      .insert(entitlementGrants)
      .values({
        botId: grant.subject.botId,
        subjectKind: candidate.kind,
        subjectId: candidate.id,
        tierId: grant.tierId,
        source: grant.source,
        createdAt: new Date(grant.createdAt),
        expiresAt: grant.expiresAt ? new Date(grant.expiresAt) : null,
      })
      .onConflictDoUpdate({
        target: [
          entitlementGrants.botId,
          entitlementGrants.subjectKind,
          entitlementGrants.subjectId,
        ],
        set: {
          tierId: grant.tierId,
          source: grant.source,
          createdAt: new Date(grant.createdAt),
          expiresAt: grant.expiresAt ? new Date(grant.expiresAt) : null,
        },
      });
  }

  async revoke(subject: EntitlementSubject): Promise<number> {
    let total = 0;
    for (const candidate of subjectParts(subject)) {
      const rows = await this.db
        .delete(entitlementGrants)
        .where(
          and(
            eq(entitlementGrants.botId, subject.botId),
            eq(entitlementGrants.subjectKind, candidate.kind),
            eq(entitlementGrants.subjectId, candidate.id),
          ),
        )
        .returning({ tierId: entitlementGrants.tierId });
      total += rows.length;
    }
    return total;
  }
}

function subjectParts(
  subject: EntitlementSubject,
): readonly { kind: "guild" | "user"; id: string }[] {
  const parts: Array<{ kind: "guild" | "user"; id: string }> = [];
  if (subject.userId) {
    parts.push({ kind: "user", id: subject.userId });
  }
  if (subject.guildId) {
    parts.push({ kind: "guild", id: subject.guildId });
  }
  return parts;
}
