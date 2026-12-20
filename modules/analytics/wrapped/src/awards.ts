import { tenantKey } from "@openbotia/ai";
import type { AiTenantIdentity } from "@openbotia/ai";

export type AwardCategory =
  "most-active" | "voice-hours" | "rising-star" | "most-helpful" | "top-inviter" | "longest-streak";

export interface AwardCandidate {
  readonly memberId: string;
  readonly statsOptedIn: boolean;
  readonly antiFarmingPassed: boolean;
  readonly messages: number;
  readonly previousMessages: number;
  readonly voiceMs: number;
  readonly netInvites: number;
  readonly streak: number;
  readonly accountCreatedAt: string;
  readonly joinedAt: string;
}

export interface AwardVoter {
  readonly memberId: string;
  readonly accountCreatedAt: string;
  readonly joinedAt: string;
}

export interface AwardResult {
  readonly tenant: AiTenantIdentity;
  readonly period: string;
  readonly category: AwardCategory;
  readonly winnerId?: string;
  readonly score: number;
}

export interface AwardRoleManager {
  rotate(
    tenant: AiTenantIdentity,
    category: AwardCategory,
    previousWinnerId: string | undefined,
    newWinnerId: string | undefined,
  ): Promise<void>;
}

export class AwardsPolicyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AwardsPolicyError";
  }
}

export class AwardsService {
  private readonly nominations = new Map<string, Set<string>>();
  private readonly votes = new Map<string, Map<string, string>>();
  private readonly roles: AwardRoleManager | undefined;
  private readonly now: () => Date;
  private readonly minimumAccountAgeDays: number;
  private readonly minimumMembershipAgeDays: number;

  constructor(
    options: {
      readonly roles?: AwardRoleManager;
      readonly now?: () => Date;
      readonly minimumAccountAgeDays?: number;
      readonly minimumMembershipAgeDays?: number;
    } = {},
  ) {
    this.roles = options.roles;
    this.now = options.now ?? (() => new Date());
    this.minimumAccountAgeDays = options.minimumAccountAgeDays ?? 30;
    this.minimumMembershipAgeDays = options.minimumMembershipAgeDays ?? 7;
  }

  eligible(candidate: AwardCandidate): boolean {
    const now = this.now().getTime();
    return (
      candidate.statsOptedIn &&
      candidate.antiFarmingPassed &&
      this.ageDays(candidate.accountCreatedAt, now) >= this.minimumAccountAgeDays &&
      this.ageDays(candidate.joinedAt, now) >= this.minimumMembershipAgeDays
    );
  }

  async runAutomatic(
    tenant: AiTenantIdentity,
    period: string,
    category: Exclude<AwardCategory, "most-helpful">,
    candidates: readonly AwardCandidate[],
    previousWinnerId?: string,
  ): Promise<AwardResult> {
    const ranked = candidates
      .filter((candidate) => this.eligible(candidate))
      .map((candidate) => ({ candidate, score: this.score(category, candidate) }))
      .sort(
        (left, right) =>
          right.score - left.score ||
          left.candidate.memberId.localeCompare(right.candidate.memberId),
      );
    const winner = ranked[0];
    const result: AwardResult = {
      tenant: { ...tenant },
      period,
      category,
      ...(winner === undefined ? {} : { winnerId: winner.candidate.memberId }),
      score: winner?.score ?? 0,
    };
    await this.roles?.rotate(tenant, category, previousWinnerId, result.winnerId);
    return result;
  }

  nominate(
    tenant: AiTenantIdentity,
    period: string,
    nominee: AwardCandidate,
    nominator: AwardVoter,
  ): void {
    this.requireEligibleVoter(nominator);
    if (!this.eligible(nominee)) {
      throw new AwardsPolicyError("This member is not eligible for nominations.");
    }
    if (nominee.memberId === nominator.memberId) {
      throw new AwardsPolicyError("Members cannot nominate themselves.");
    }
    const set =
      this.nominations.get(this.nominationKey(tenant, period, nominee.memberId)) ?? new Set();
    set.add(nominator.memberId);
    this.nominations.set(this.nominationKey(tenant, period, nominee.memberId), set);
  }

  vote(
    tenant: AiTenantIdentity,
    period: string,
    category: AwardCategory,
    voter: AwardVoter,
    nomineeId: string,
  ): void {
    this.requireEligibleVoter(voter);
    const voteKey = `${serverTenantKey(tenant)}:${period}:${category}`;
    const votes = this.votes.get(voteKey) ?? new Map<string, string>();
    if (votes.has(voter.memberId)) {
      throw new AwardsPolicyError("This member already voted for this award period.");
    }
    if (voter.memberId === nomineeId) {
      throw new AwardsPolicyError("Members cannot vote for themselves.");
    }
    if (!this.nominations.has(this.nominationKey(tenant, period, nomineeId))) {
      throw new AwardsPolicyError("The selected member was not nominated.");
    }
    votes.set(voter.memberId, nomineeId);
    this.votes.set(voteKey, votes);
  }

  nominationCount(tenant: AiTenantIdentity, period: string, nomineeId: string): number {
    return this.nominations.get(this.nominationKey(tenant, period, nomineeId))?.size ?? 0;
  }

  helpfulWinner(tenant: AiTenantIdentity, period: string): AwardResult {
    const votes =
      this.votes.get(`${serverTenantKey(tenant)}:${period}:most-helpful`) ??
      new Map<string, string>();
    const counts = new Map<string, number>();
    for (const nominee of votes.values()) {
      counts.set(nominee, (counts.get(nominee) ?? 0) + 1);
    }
    const ranked = [...counts.entries()].sort(
      ([leftId, leftCount], [rightId, rightCount]) =>
        rightCount - leftCount || leftId.localeCompare(rightId),
    );
    const winner = ranked[0];
    return {
      tenant: { ...tenant },
      period,
      category: "most-helpful",
      ...(winner === undefined ? {} : { winnerId: winner[0] }),
      score: winner?.[1] ?? 0,
    };
  }

  private score(
    category: Exclude<AwardCategory, "most-helpful">,
    candidate: AwardCandidate,
  ): number {
    switch (category) {
      case "most-active":
        return candidate.messages;
      case "voice-hours":
        return candidate.voiceMs / 3_600_000;
      case "rising-star":
        return candidate.messages - candidate.previousMessages;
      case "top-inviter":
        return candidate.netInvites;
      case "longest-streak":
        return candidate.streak;
    }
  }

  private ageDays(timestamp: string, now: number): number {
    return Math.floor((now - Date.parse(timestamp)) / 86_400_000);
  }

  private nominationKey(tenant: AiTenantIdentity, period: string, nomineeId: string): string {
    return `${serverTenantKey(tenant)}:${period}:${nomineeId}`;
  }

  private requireEligibleVoter(voter: AwardVoter): void {
    const now = this.now().getTime();
    if (
      this.ageDays(voter.accountCreatedAt, now) < this.minimumAccountAgeDays ||
      this.ageDays(voter.joinedAt, now) < this.minimumMembershipAgeDays
    ) {
      throw new AwardsPolicyError(
        "This member does not meet the account or server age requirement for voting.",
      );
    }
  }
}

function serverTenantKey(tenant: AiTenantIdentity): string {
  return tenantKey({
    botId: tenant.botId,
    ...(tenant.guildId === undefined ? {} : { guildId: tenant.guildId }),
  });
}
