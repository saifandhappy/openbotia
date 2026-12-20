export type SocialTerms = "official-api" | "public-feed" | "unofficial";

export interface SocialProvider {
  readonly descriptor: {
    name: string;
    platform: string;
    kind: "social";
    terms: SocialTerms;
    requirements: readonly string[];
    rateLimitPerMinute: number;
    supportsFeeds: boolean;
    supportsLookups: boolean;
  };
  configured(): boolean;
  lookup(reference: string): Promise<SocialCard | undefined>;
  list(
    account: string,
    cursor?: string,
  ): Promise<{
    items: readonly SocialItem[];
    cursor?: string;
  }>;
}

export interface SocialCard {
  platform: string;
  id: string;
  displayName: string;
  url: string;
  description?: string;
  sensitive: boolean;
}

export interface SocialItem {
  id: string;
  account: string;
  url: string;
  text: string;
  author: string;
  publishedAt: Date;
  sensitive: boolean;
  isReply: boolean;
  isRepost: boolean;
  mediaUrls: readonly string[];
}

export interface FeedFilter {
  include: readonly string[];
  exclude: readonly string[];
  noReplies: boolean;
  noReposts: boolean;
}

export interface FeedSubscription {
  id: string;
  provider: string;
  account: string;
  destinationChannelId: string;
  isAgeRestricted: boolean;
  lastItemId?: string;
  paused: boolean;
  filter: FeedFilter;
}

export interface FeedDelivery {
  subscriptionId: string;
  destinationChannelId: string;
  item: SocialItem;
}

export class SocialProviderRegistry {
  private readonly providers = new Map<string, SocialProvider>();

  register(provider: SocialProvider): this {
    if (provider.descriptor.terms === "unofficial") {
      throw new Error("Unofficial social providers are not accepted by the core module.");
    }
    if (this.providers.has(provider.descriptor.name)) {
      throw new Error(`Social provider "${provider.descriptor.name}" is already registered.`);
    }
    this.providers.set(provider.descriptor.name, provider);
    return this;
  }

  get(name: string): SocialProvider | undefined {
    return this.providers.get(name);
  }

  configuredNames(): readonly string[] {
    return [...this.providers.values()]
      .filter((provider) => provider.configured())
      .map((provider) => provider.descriptor.name)
      .sort();
  }
}

export class ProviderQuota {
  private readonly calls = new Map<string, readonly number[]>();
  private readonly maximum: number;
  private readonly windowMs: number;

  constructor(maximum: number, windowMs = 60_000) {
    this.maximum = maximum;
    this.windowMs = windowMs;
  }

  consume(provider: string, nowMs: number): boolean {
    const current = (this.calls.get(provider) ?? []).filter((time) => time > nowMs - this.windowMs);
    if (current.length >= this.maximum) {
      this.calls.set(provider, current);
      return false;
    }
    this.calls.set(provider, [...current, nowMs]);
    return true;
  }
}

export function selectFeedItems(
  items: readonly SocialItem[],
  lastItemId: string | undefined,
  filter: FeedFilter,
  ageRestrictedChannel: boolean,
  cap = 20,
): readonly SocialItem[] {
  const seenIds = new Set<string>();
  const sorted = items
    .slice()
    .sort((a, b) => a.publishedAt.getTime() - b.publishedAt.getTime() || a.id.localeCompare(b.id));
  const lastIndex =
    lastItemId === undefined ? -1 : sorted.findIndex((item) => item.id === lastItemId);
  return sorted
    .filter((_item, index) => lastIndex === -1 || index > lastIndex)
    .filter((item) => !item.sensitive || ageRestrictedChannel)
    .filter((item) => itemMatchesFilter(item, filter))
    .filter((item) => {
      if (seenIds.has(item.id)) {
        return false;
      }
      seenIds.add(item.id);
      return true;
    })
    .slice(0, cap)
    .map(cloneItem);
}

export function planFeedFanout(
  subscriptions: readonly FeedSubscription[],
  itemsByProviderAccount: ReadonlyMap<string, readonly SocialItem[]>,
  capPerSubscription = 20,
): readonly FeedDelivery[] {
  const deliveries: FeedDelivery[] = [];
  for (const subscription of subscriptions.filter((item) => !item.paused)) {
    const key = feedKey(subscription.provider, subscription.account);
    const items = selectFeedItems(
      itemsByProviderAccount.get(key) ?? [],
      subscription.lastItemId,
      subscription.filter,
      subscription.isAgeRestricted,
      capPerSubscription,
    );
    for (const item of items) {
      deliveries.push({
        subscriptionId: subscription.id,
        destinationChannelId: subscription.destinationChannelId,
        item,
      });
    }
  }
  return deliveries.sort(
    (a, b) =>
      a.subscriptionId.localeCompare(b.subscriptionId) ||
      a.item.publishedAt.getTime() - b.item.publishedAt.getTime() ||
      a.item.id.localeCompare(b.item.id),
  );
}

export function feedKey(provider: string, account: string): string {
  return `${provider}:${account.trim().toLocaleLowerCase()}`;
}

export function repostDecision(
  url: string,
  providerAllowed: boolean,
  userEnabled: boolean,
): { allowed: boolean; embedOnly: boolean; reason?: string } {
  if (!userEnabled) {
    return { allowed: false, embedOnly: true, reason: "Link reposting is off." };
  }
  if (!providerAllowed || !/^https:\/\//i.test(url)) {
    return { allowed: false, embedOnly: true, reason: "The link provider is unavailable." };
  }
  return { allowed: true, embedOnly: true };
}

function itemMatchesFilter(item: SocialItem, filter: FeedFilter): boolean {
  if (filter.noReplies && item.isReply) {
    return false;
  }
  if (filter.noReposts && item.isRepost) {
    return false;
  }
  const haystack = `${item.author}\n${item.text}`.toLocaleLowerCase();
  if (filter.exclude.some((word) => haystack.includes(word.toLocaleLowerCase()))) {
    return false;
  }
  if (
    filter.include.length > 0 &&
    !filter.include.some((word) => haystack.includes(word.toLocaleLowerCase()))
  ) {
    return false;
  }
  return true;
}

function cloneItem(item: SocialItem): SocialItem {
  return {
    ...item,
    publishedAt: new Date(item.publishedAt),
    mediaUrls: [...item.mediaUrls],
  };
}
