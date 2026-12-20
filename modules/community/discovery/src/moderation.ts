import { z } from "zod";

export const discoveryListingDraftSchema = z
  .object({
    name: z.string().trim().min(1).max(100),
    iconAssetId: z.string().max(128).optional(),
    shortDescription: z.string().trim().min(8).max(160),
    longDescription: z.string().trim().min(20).max(10_000),
    tags: z.array(z.string().trim().min(1).max(40)).max(10),
    language: z.string().regex(/^[a-z]{2,8}(?:-[A-Z]{2})?$/),
    category: z.enum(["community", "gaming", "creative", "education", "technology", "other"]),
    inviteCode: z.string().regex(/^[A-Za-z0-9-]{3,100}$/),
    sharedScriptIds: z.array(z.string().min(1).max(128)).max(10),
    memberCount: z.number().int().min(1).max(100_000_000),
    serverAgeDays: z.number().int().min(0).max(30_000),
  })
  .strict();

export type DiscoveryListingDraft = z.infer<typeof discoveryListingDraftSchema>;

const BLOCKED_CONTENT_PATTERNS = [
  /<\s*(script|iframe|object|embed|img)\b/i,
  /\b(sexual|porn|explicit|nsfw)\b/i,
  /\b(nazi|white power|racial supremacy)\b/i,
  /\b(self[- ]?harm promotion|pro[- ]?(suicide|anorexia))\b/i,
  /\b(account trading|fake giveaway|crypto recovery|send (?:your )?token)\b/i,
  /\b(minors).{0,60}\b(private (?:chat|contact)|dm me)\b/i,
] as const;

export interface AutomaticModerationResult {
  readonly safe: boolean;
  readonly reasons: readonly string[];
  readonly shortDescription: string;
  readonly longDescription: string;
}

export function moderateDiscoveryDraft(
  draft: DiscoveryListingDraft,
  minimumMembers: number,
  minimumAgeDays: number,
): AutomaticModerationResult {
  const reasons: string[] = [];
  const shortDescription = sanitizeDiscoveryText(draft.shortDescription);
  const longDescription = sanitizeDiscoveryText(draft.longDescription);
  if (draft.memberCount < minimumMembers) {
    reasons.push(`The server has fewer than ${minimumMembers} members.`);
  }
  if (draft.serverAgeDays < minimumAgeDays) {
    reasons.push(`The server is younger than ${minimumAgeDays} days.`);
  }
  for (const pattern of BLOCKED_CONTENT_PATTERNS) {
    if (
      pattern.test(draft.name) ||
      pattern.test(draft.shortDescription) ||
      pattern.test(draft.longDescription) ||
      pattern.test(draft.tags.join(" "))
    ) {
      reasons.push("The listing contains content that is not allowed in the directory.");
    }
  }
  if (draft.longDescription !== longDescription || draft.shortDescription !== shortDescription) {
    reasons.push("Unsafe markup or a remote image/link was removed and needs operator review.");
  }
  return {
    safe: reasons.length === 0,
    reasons: [...new Set(reasons)],
    shortDescription,
    longDescription,
  };
}

export function sanitizeDiscoveryText(input: string): string {
  return input
    .replace(/<[^>]*>/g, "")
    .replace(/!\[[^\]]*]\([^)]*\)/g, "")
    .replace(/\[([^\]]+)]\((?!https:\/\/(?:discord\.gg|discord\.com\/invite)\/)[^)]+\)/g, "$1")
    .replace(/\bhttps?:\/\/(?!discord\.gg\/|discord\.com\/invite\/)\S+/gi, "")
    .replace(/\bjavascript:/gi, "")
    .trim();
}
