import { AiNotConfiguredError, assertSameTenant } from "@openbotia/ai";
import type { AiGateway, AiTenantIdentity } from "@openbotia/ai";

export interface ActivityStat {
  readonly memberId: string;
  readonly displayName: string;
  readonly statsOptedIn: boolean;
  readonly allowPeopleCard: boolean;
  readonly messages: number;
  readonly voiceMs: number;
  readonly activeDays: number;
  readonly busiestDay: string;
  readonly usualHour: number;
  readonly longestStreak: number;
  readonly levelsGained: number;
  readonly rankChange: number;
  readonly topChannels: readonly string[];
  readonly mostRepliedTo?: {
    readonly memberId: string;
    readonly displayName: string;
    readonly allowPeopleCard: boolean;
  };
}

export interface WrappedServerStat {
  readonly memberId?: string;
  readonly displayName: string;
  readonly statsOptedIn: boolean;
  readonly messages: number;
  readonly voiceMs: number;
  readonly activeDays: number;
}

export interface WrappedCard {
  readonly id: "totals" | "peaks" | "places" | "people" | "growth" | "extras";
  readonly title: string;
  readonly data: Readonly<Record<string, number | string | readonly string[]>>;
}

export interface MemberRecap {
  readonly tenant: AiTenantIdentity;
  readonly memberId: string;
  readonly period: string;
  readonly visibility: "private" | "shared";
  readonly partial: boolean;
  readonly cards: readonly WrappedCard[];
  readonly writtenSummary?: string;
}

export interface ServerRecap {
  readonly tenant: AiTenantIdentity;
  readonly period: string;
  readonly partial: boolean;
  readonly cards: readonly WrappedCard[];
  readonly writtenSummary?: string;
}

export class WrappedPolicyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WrappedPolicyError";
  }
}

export interface RecapServiceOptions {
  readonly gateway?: AiGateway;
  readonly minimumHistoryDays?: number;
}

export class RecapService {
  private readonly gateway: AiGateway | undefined;
  private readonly minimumHistoryDays: number;

  constructor(options: RecapServiceOptions = {}) {
    this.gateway = options.gateway;
    this.minimumHistoryDays = options.minimumHistoryDays ?? 300;
  }

  member(
    tenant: AiTenantIdentity,
    stat: ActivityStat,
    historyDays: number,
    period = `${new Date().getUTCFullYear()}`,
  ): MemberRecap {
    if (tenant.userId !== undefined && tenant.userId !== stat.memberId) {
      assertSameTenant(tenant, { ...tenant, userId: stat.memberId }, true);
    }
    if (!stat.statsOptedIn) {
      return {
        tenant: { ...tenant },
        memberId: stat.memberId,
        period,
        visibility: "private",
        partial: true,
        cards: [],
      };
    }
    const cards: WrappedCard[] = [
      {
        id: "totals",
        title: "Totals",
        data: {
          messages: stat.messages,
          voiceHours: Math.round((stat.voiceMs / 3_600_000) * 10) / 10,
          activeDays: stat.activeDays,
        },
      },
      {
        id: "peaks",
        title: "Your peaks",
        data: {
          busiestDay: stat.busiestDay,
          usualHour: stat.usualHour,
          longestStreak: stat.longestStreak,
        },
      },
      {
        id: "places",
        title: "Your places",
        data: { topChannels: [...stat.topChannels] },
      },
      {
        id: "growth",
        title: "Growth",
        data: { levelsGained: stat.levelsGained, rankChange: stat.rankChange },
      },
    ];
    if (stat.allowPeopleCard && stat.mostRepliedTo?.allowPeopleCard) {
      cards.push({
        id: "people",
        title: "People",
        data: { mostRepliedTo: stat.mostRepliedTo.displayName },
      });
    }
    return {
      tenant: { ...tenant },
      memberId: stat.memberId,
      period,
      visibility: "private",
      partial: historyDays < this.minimumHistoryDays,
      cards,
    };
  }

  share(tenant: AiTenantIdentity, recap: MemberRecap, actorId: string): MemberRecap {
    assertSameTenant(tenant, recap.tenant, true);
    if (actorId !== recap.memberId) {
      throw new WrappedPolicyError("Only the member represented by a recap may share it.");
    }
    return { ...recap, visibility: "shared" };
  }

  server(
    tenant: AiTenantIdentity,
    stats: readonly WrappedServerStat[],
    historyDays: number,
    period = `${new Date().getUTCFullYear()}`,
  ): ServerRecap {
    const optedIn = stats.filter((stat) => stat.statsOptedIn);
    const messages = optedIn.reduce((sum, stat) => sum + stat.messages, 0);
    const voiceMs = optedIn.reduce((sum, stat) => sum + stat.voiceMs, 0);
    const activeDays = Math.max(0, ...optedIn.map((stat) => stat.activeDays));
    return {
      tenant: { ...tenant },
      period,
      partial: historyDays < this.minimumHistoryDays,
      cards: [
        {
          id: "totals",
          title: "Server totals",
          data: {
            messages,
            voiceHours: Math.round((voiceMs / 3_600_000) * 10) / 10,
            uniqueActiveMembers: optedIn.length,
          },
        },
        {
          id: "peaks",
          title: "Server peaks",
          data: { maximumActiveDays: activeDays },
        },
      ],
    };
  }

  async writtenSummary(
    tenant: AiTenantIdentity,
    recap: MemberRecap | ServerRecap,
  ): Promise<string> {
    if (!this.gateway?.configured) {
      throw new AiNotConfiguredError("wrapped-summary");
    }
    const numericContext = recap.cards
      .filter((card) => card.id !== "people")
      .map((card) => ({
        id: card.id,
        data:
          card.id === "places"
            ? { channelNames: card.data["topChannels"] }
            : Object.fromEntries(
                Object.entries(card.data).filter(([, value]) => typeof value !== "string"),
              ),
      }));
    const completion = await this.gateway.complete(
      {
        tenant,
        feature: "wrapped-summary",
        system:
          "Write one short, warm year-in-review sentence from the numeric recap data only. Never invent facts.",
        messages: [
          {
            role: "user",
            content: `NUMERIC DATA ONLY: ${JSON.stringify(numericContext)}`,
            untrusted: true,
          },
        ],
        effort: "low",
        maxOutputTokens: 300,
        estimatedCostMicros: 5,
      },
      { resourceId: recap.period },
    );
    if (completion.stopReason === "refusal" || completion.stopReason === "content_filter") {
      return "A written recap is unavailable for this period.";
    }
    return completion.text?.trim() || "A written recap is unavailable for this period.";
  }
}
