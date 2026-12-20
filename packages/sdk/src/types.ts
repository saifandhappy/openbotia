export type JsonPrimitive = null | boolean | number | string;
export type JsonValue = JsonPrimitive | JsonValue[] | { [key: string]: JsonValue };

export type SettingScope = "guild" | "channel" | "role" | "member" | "user";

export interface LocalizedText {
  key: string;
  fallback: string;
}

export interface WebCommandArgument {
  name: string;
  description: string;
  type: "string" | "number" | "boolean" | "member" | "user" | "role" | "channel" | "duration";
  required: boolean;
  rest: boolean;
  choices: string[];
  minLength?: number;
  maxLength?: number;
  min?: number;
  max?: number;
}

export interface WebCommandFlag {
  name: string;
  description: string;
  type: "string" | "number" | "boolean";
  defaultValue?: JsonValue;
  choices: string[];
  min?: number;
  max?: number;
}

export interface WebCommand {
  path: string;
  moduleId: string;
  aliases: string[];
  summary: string;
  description: string;
  arguments: WebCommandArgument[];
  flags: WebCommandFlag[];
  permission?: string;
  botPermissions: string[];
  scope: "guild" | "dm" | "both";
  cooldownMs?: number;
  slash: boolean;
  examples: string[];
}

export interface WebSetting {
  key: string;
  type: string;
  label: string;
  help: string;
  scope: SettingScope;
  permission?: string;
  sensitive: boolean;
  defaultValue?: JsonValue;
  schema: Record<string, unknown>;
}

export interface WebModule {
  id: string;
  name: string;
  description: string;
  defaultEnabled: boolean;
  commands: WebCommand[];
  settings: WebSetting[];
  retention: {
    category: string;
    stores: "configuration" | "operational" | "message" | "none";
    retention: string;
  };
}

export interface ManifestDocument {
  schemaVersion: 1;
  modules: WebModule[];
}

export interface ApiProblem {
  code: string;
  message: string;
  requestId: string;
  field?: string;
}

export interface ProblemResponse {
  error: ApiProblem;
}

export interface SessionUser {
  id: string;
  username: string;
  displayName: string;
  avatarUrl?: string;
}

export interface SessionResponse {
  authenticated: boolean;
  user?: SessionUser;
  csrfToken?: string;
  expiresAt?: string;
  operator: boolean;
}

export interface GuildSummary {
  id: string;
  name: string;
  iconUrl?: string;
  owner: boolean;
  permissions: string[];
}

export interface SettingValueResponse {
  key: string;
  value: JsonValue | null;
  sensitive: boolean;
  source: "stored" | "default" | "unknown";
  version: string;
}

export interface SettingUpdateInput {
  value: JsonValue;
  expectedVersion: string;
  reason?: string;
}

export interface AuditEntryView {
  id: string;
  guildId: string;
  settingKey: string;
  oldValue: JsonValue | "[redacted]";
  newValue: JsonValue | "[redacted]";
  actor: {
    id: string;
    kind: "system" | "member" | "api" | "assistant";
  };
  source: string;
  createdAt: string;
  batchId?: string;
  undoOf?: string;
  undoneAt?: string;
}

export interface CursorPage<T> {
  items: T[];
  nextCursor?: string;
  hasMore: boolean;
}

export type ServiceState =
  "operational" | "degraded" | "partial_outage" | "major_outage" | "not_configured";

export interface StatusComponent {
  id: string;
  name: string;
  state: ServiceState;
  detail?: string;
  lastCheckedAt?: string;
}

export interface StatusSnapshot {
  state: ServiceState;
  updatedAt: string;
  components: StatusComponent[];
  incidents: StatusIncident[];
  shardSummary?: {
    connected: number;
    total: number;
    averageLatencyMs?: number;
  };
}

export interface StatusIncident {
  id: string;
  title: string;
  state: "investigating" | "identified" | "monitoring" | "resolved";
  startedAt: string;
  resolvedAt?: string;
  affectedComponents: string[];
  updates: {
    at: string;
    message: string;
  }[];
}

export interface HealthResponse {
  status: "ok" | "degraded" | "unavailable";
  checks: {
    api: "ok" | "degraded" | "unavailable";
    database: "ok" | "degraded" | "unavailable";
    sessions: "ok" | "degraded" | "unavailable";
  };
  observedAt: string;
}

export interface TicketSummary {
  id: string;
  guildId: string;
  state: "open" | "closed";
  subject: string;
  openerId: string;
  claimedById?: string;
  createdAt: string;
  updatedAt: string;
}

export interface TicketDetail extends TicketSummary {
  transcriptAvailable: boolean;
}

export interface TicketCreateReplyInput {
  content: string;
}

export interface TicketCloseInput {
  reason?: string;
}

export interface GiveawaySummary {
  id: string;
  guildId: string;
  state: "scheduled" | "open" | "ended" | "cancelled";
  prize: string;
  endsAt: string;
  winnerCount: number;
  entryCount: number;
}

export interface GiveawayEntry {
  userId: string;
  enteredAt: string;
}

export interface GiveawayCreateInput {
  prize: string;
  endsAt: string;
  winnerCount: number;
  channelId?: string;
  description?: string;
}

export interface GiveawayUpdateInput {
  prize?: string;
  endsAt?: string;
  winnerCount?: number;
  channelId?: string;
  description?: string;
}

export interface TranscriptMessage {
  id: string;
  authorId: string;
  authorName: string;
  content: string;
  createdAt: string;
  attachments: {
    name: string;
    url: string;
  }[];
}

export interface TicketTranscript {
  ticketId: string;
  guildId: string;
  messages: TranscriptMessage[];
  generatedAt: string;
}

export interface LeaderboardEntry {
  rank: number;
  memberId: string;
  displayName: string;
  avatarUrl?: string;
  level: number;
  xp: number;
}

export interface PublicLeaderboard {
  guildId: string;
  guildName: string;
  slug: string;
  updatedAt: string;
  members: LeaderboardEntry[];
}

export interface SetupInvitation {
  guildId: string;
  guildName: string;
  expiresAt: string;
  completed: boolean;
  steps: {
    id: string;
    title: string;
    description: string;
    required: boolean;
  }[];
}
