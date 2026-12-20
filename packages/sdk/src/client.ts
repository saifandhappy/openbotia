import { errorFromResponse } from "./errors.js";
import type {
  AuditEntryView,
  GiveawayCreateInput,
  GiveawayEntry,
  GiveawaySummary,
  GiveawayUpdateInput,
  GuildSummary,
  HealthResponse,
  ManifestDocument,
  PublicLeaderboard,
  SessionResponse,
  SettingUpdateInput,
  SettingValueResponse,
  SetupInvitation,
  StatusSnapshot,
  TicketCloseInput,
  TicketCreateReplyInput,
  TicketDetail,
  TicketSummary,
  TicketTranscript,
  WebCommand,
} from "./types.js";

export interface OpenBotiaClientOptions {
  baseUrl: string;
  fetch?: typeof globalThis.fetch;
  apiKey?: string;
  credentials?: RequestCredentials;
  csrfToken?: string;
}

export interface ListOptions {
  cursor?: string;
  limit?: number;
  signal?: AbortSignal | undefined;
}

export class OpenBotiaClient {
  private readonly baseUrl: URL;
  private readonly fetcher: typeof globalThis.fetch;
  private readonly credentials: RequestCredentials;
  private apiKey?: string;
  private csrfToken?: string;

  constructor(options: OpenBotiaClientOptions) {
    const baseUrl = new URL(options.baseUrl);
    if (!["http:", "https:"].includes(baseUrl.protocol)) {
      throw new TypeError("OpenBotia baseUrl must use HTTP or HTTPS.");
    }
    baseUrl.pathname = `${baseUrl.pathname.replace(/\/+$/, "")}/`;
    baseUrl.search = "";
    baseUrl.hash = "";
    this.baseUrl = baseUrl;
    this.fetcher = options.fetch ?? globalThis.fetch.bind(globalThis);
    this.credentials = options.credentials ?? "include";
    if (options.apiKey !== undefined) {
      this.apiKey = options.apiKey;
    }
    if (options.csrfToken !== undefined) {
      this.csrfToken = options.csrfToken;
    }
  }

  async session(signal?: AbortSignal): Promise<SessionResponse> {
    const result = await this.request<SessionResponse>("/v1/auth/session", { signal });
    if (result.csrfToken !== undefined) {
      this.csrfToken = result.csrfToken;
    }
    return result;
  }

  async logout(): Promise<void> {
    await this.request<void>("/v1/auth/logout", {
      method: "POST",
      body: {},
      stateChanging: true,
    });
    delete this.csrfToken;
  }

  async guilds(signal?: AbortSignal): Promise<GuildSummary[]> {
    return this.request("/v1/me/guilds", { signal });
  }

  async manifest(signal?: AbortSignal): Promise<ManifestDocument> {
    return this.request("/v1/manifest", { signal });
  }

  async commands(signal?: AbortSignal): Promise<WebCommand[]> {
    return this.request("/v1/commands", { signal });
  }

  async status(signal?: AbortSignal): Promise<StatusSnapshot> {
    return this.request("/v1/status", { signal });
  }

  async health(signal?: AbortSignal): Promise<HealthResponse> {
    return this.request("/health/ready", { signal });
  }

  async leaderboard(guildId: string, signal?: AbortSignal): Promise<PublicLeaderboard> {
    return this.request(`/v1/public/guilds/${segment(guildId)}/leaderboard`, { signal });
  }

  async setupInvitation(token: string, signal?: AbortSignal): Promise<SetupInvitation> {
    return this.request(`/v1/setup/${segment(token)}`, { signal });
  }

  async guildManifest(guildId: string, signal?: AbortSignal): Promise<ManifestDocument> {
    return this.request(`/v1/guilds/${segment(guildId)}/manifest`, { signal });
  }

  async setting(guildId: string, key: string, signal?: AbortSignal): Promise<SettingValueResponse> {
    return this.request(`/v1/guilds/${segment(guildId)}/settings/${segment(key)}`, { signal });
  }

  async updateSetting(
    guildId: string,
    key: string,
    input: SettingUpdateInput,
    signal?: AbortSignal,
  ): Promise<SettingValueResponse> {
    return this.request(`/v1/guilds/${segment(guildId)}/settings/${segment(key)}`, {
      method: "PUT",
      body: input,
      signal,
      stateChanging: true,
    });
  }

  async audit(
    guildId: string,
    options: ListOptions & { settingKey?: string; source?: string } = {},
  ): Promise<AuditEntryView[]> {
    const query = queryString({
      cursor: options.cursor,
      limit: options.limit,
      setting_key: options.settingKey,
      source: options.source,
    });
    return this.request(`/v1/guilds/${segment(guildId)}/audit${query}`, {
      signal: options.signal,
    });
  }

  async undoAudit(guildId: string, id: string, expectedCreatedAt: string): Promise<AuditEntryView> {
    return this.request(`/v1/guilds/${segment(guildId)}/audit/${segment(id)}/undo`, {
      method: "POST",
      body: { expectedCreatedAt },
      stateChanging: true,
    });
  }

  async tickets(guildId: string, options: ListOptions = {}): Promise<TicketSummary[]> {
    return this.request(
      `/v1/guilds/${segment(guildId)}/tickets${queryString({
        cursor: options.cursor,
        limit: options.limit,
      })}`,
      { signal: options.signal },
    );
  }

  async ticket(guildId: string, ticketId: string): Promise<TicketDetail> {
    return this.request(`/v1/guilds/${segment(guildId)}/tickets/${segment(ticketId)}`);
  }

  async transcript(guildId: string, ticketId: string): Promise<TicketTranscript> {
    return this.request(`/v1/guilds/${segment(guildId)}/tickets/${segment(ticketId)}/transcript`);
  }

  async replyToTicket(
    guildId: string,
    ticketId: string,
    input: TicketCreateReplyInput,
  ): Promise<TicketDetail> {
    return this.request(`/v1/guilds/${segment(guildId)}/tickets/${segment(ticketId)}/reply`, {
      method: "POST",
      body: input,
      stateChanging: true,
    });
  }

  async claimTicket(guildId: string, ticketId: string): Promise<TicketDetail> {
    return this.request(`/v1/guilds/${segment(guildId)}/tickets/${segment(ticketId)}/claim`, {
      method: "POST",
      body: {},
      stateChanging: true,
    });
  }

  async closeTicket(
    guildId: string,
    ticketId: string,
    input: TicketCloseInput,
  ): Promise<TicketDetail> {
    return this.request(`/v1/guilds/${segment(guildId)}/tickets/${segment(ticketId)}/close`, {
      method: "POST",
      body: input,
      stateChanging: true,
    });
  }

  async reopenTicket(guildId: string, ticketId: string): Promise<TicketDetail> {
    return this.request(`/v1/guilds/${segment(guildId)}/tickets/${segment(ticketId)}/reopen`, {
      method: "POST",
      body: {},
      stateChanging: true,
    });
  }

  async giveaways(guildId: string, options: ListOptions = {}): Promise<GiveawaySummary[]> {
    return this.request(
      `/v1/guilds/${segment(guildId)}/giveaways${queryString({
        cursor: options.cursor,
        limit: options.limit,
      })}`,
      { signal: options.signal },
    );
  }

  async giveaway(guildId: string, giveawayId: string): Promise<GiveawaySummary> {
    return this.request(`/v1/guilds/${segment(guildId)}/giveaways/${segment(giveawayId)}`);
  }

  async createGiveaway(guildId: string, input: GiveawayCreateInput): Promise<GiveawaySummary> {
    return this.request(`/v1/guilds/${segment(guildId)}/giveaways`, {
      method: "POST",
      body: input,
      stateChanging: true,
    });
  }

  async updateGiveaway(
    guildId: string,
    giveawayId: string,
    input: GiveawayUpdateInput,
  ): Promise<GiveawaySummary> {
    return this.request(`/v1/guilds/${segment(guildId)}/giveaways/${segment(giveawayId)}`, {
      method: "PATCH",
      body: input,
      stateChanging: true,
    });
  }

  async endGiveaway(guildId: string, giveawayId: string): Promise<GiveawaySummary> {
    return this.request(`/v1/guilds/${segment(guildId)}/giveaways/${segment(giveawayId)}/end`, {
      method: "POST",
      body: {},
      stateChanging: true,
    });
  }

  async rerollGiveaway(guildId: string, giveawayId: string): Promise<GiveawaySummary> {
    return this.request(`/v1/guilds/${segment(guildId)}/giveaways/${segment(giveawayId)}/reroll`, {
      method: "POST",
      body: {},
      stateChanging: true,
    });
  }

  async cancelGiveaway(guildId: string, giveawayId: string): Promise<GiveawaySummary> {
    return this.request(`/v1/guilds/${segment(guildId)}/giveaways/${segment(giveawayId)}/cancel`, {
      method: "POST",
      body: {},
      stateChanging: true,
    });
  }

  async giveawayEntries(
    guildId: string,
    giveawayId: string,
    options: ListOptions = {},
  ): Promise<GiveawayEntry[]> {
    return this.request(
      `/v1/guilds/${segment(guildId)}/giveaways/${segment(giveawayId)}/entries${queryString({
        cursor: options.cursor,
        limit: options.limit,
      })}`,
      { signal: options.signal },
    );
  }

  private async request<T>(
    pathname: string,
    options: {
      method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
      body?: unknown;
      signal?: AbortSignal | undefined;
      stateChanging?: boolean;
    } = {},
  ): Promise<T> {
    const url = new URL(pathname.replace(/^\/+/, ""), this.baseUrl);
    const headers = new Headers({
      accept: "application/json",
    });
    if (this.apiKey !== undefined) {
      headers.set("authorization", `Bearer ${this.apiKey}`);
    }
    if (options.body !== undefined) {
      headers.set("content-type", "application/json");
    }
    if (options.stateChanging === true && this.apiKey === undefined) {
      if (this.csrfToken === undefined) {
        throw new Error("A CSRF token is required. Fetch the session before changing state.");
      }
      headers.set("x-csrf-token", this.csrfToken);
    }

    const response = await this.fetcher(url, {
      method: options.method ?? "GET",
      credentials: this.credentials,
      headers,
      ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
      ...(options.signal !== undefined ? { signal: options.signal } : {}),
    });
    if (!response.ok) {
      throw await errorFromResponse(response);
    }
    if (response.status === 204) {
      return undefined as T;
    }
    return (await response.json()) as T;
  }
}

function segment(value: string): string {
  return encodeURIComponent(value);
}

function queryString(values: Record<string, string | number | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) {
    if (value !== undefined) {
      search.set(key, String(value));
    }
  }
  const result = search.toString();
  return result ? `?${result}` : "";
}
