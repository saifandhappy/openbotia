export type ImageOperation =
  | "grayscale"
  | "invert"
  | "sepia"
  | "tint"
  | "saturate"
  | "brightness"
  | "contrast"
  | "hue"
  | "posterize"
  | "threshold"
  | "duotone"
  | "blur"
  | "motionblur"
  | "sharpen"
  | "pixelate"
  | "mosaic"
  | "bulge"
  | "pinch"
  | "swirl"
  | "wave"
  | "fisheye"
  | "stretch"
  | "squish"
  | "liquify"
  | "magik"
  | "flip"
  | "flop"
  | "rotate"
  | "resize"
  | "crop"
  | "square"
  | "circle"
  | "mirror"
  | "tile"
  | "deepfry"
  | "jpeg"
  | "emboss"
  | "edges"
  | "sketch"
  | "oil"
  | "halftone"
  | "glitch"
  | "ascii"
  | "vaporwave"
  | "night"
  | "thermal"
  | "caption"
  | "meme"
  | "speechbubble"
  | "watermark"
  | "label"
  | "border"
  | "frame"
  | "overlay"
  | "rainbow"
  | "flag"
  | "spin"
  | "shake"
  | "bounce"
  | "pulse"
  | "wobble"
  | "rain"
  | "scroll"
  | "zoom"
  | "boom"
  | "petpet"
  | "blend"
  | "sidebyside"
  | "collage"
  | "togif"
  | "topng"
  | "towebp"
  | "speed"
  | "reverse"
  | "frames"
  | "removebg"
  | "palette"
  | "dominant"
  | "imageinfo"
  | "ocr";

export type InputKind =
  | "attachment"
  | "argument-url"
  | "mentioned-avatar"
  | "emoji"
  | "reply"
  | "recent-channel"
  | "caller-avatar";

export interface ImageInputCandidate {
  kind: InputKind;
  reference: string;
  authorMemberId?: string;
  bytes?: number;
  width?: number;
  height?: number;
  frames?: number;
  authorOptedOut?: boolean;
}

export interface ImageSourceResolver {
  resolve(candidates: readonly ImageInputCandidate[]): Promise<ImageInputCandidate | undefined>;
}

export interface ImageFetchAdapter {
  readonly descriptor: {
    name: string;
    kind: "hardened-fetcher";
    terms: "self-hosted";
    requirements: readonly string[];
  };
  fetch(url: string, limits: ImageLimits): Promise<{ objectKey: string; contentType: string }>;
}

export interface OptionalImageProvider {
  readonly descriptor: {
    name: string;
    kind: "background-removal" | "ocr";
    terms: "official-api";
    requirements: readonly ["api_key"];
    rateLimitPerMinute: number;
  };
  configured(): boolean;
}

export interface ImageLimits {
  maxBytes: number;
  maxPixels: number;
  maxFrames: number;
  maxOutputBytes: number;
  maxAnimatedFlashHz: number;
}

export interface ImageJob {
  id: string;
  botId: string;
  guildId: string;
  requestedBy: string;
  operation: ImageOperation;
  sourceObjectKey: string;
  parameters: Readonly<Record<string, string | number | boolean>>;
  animatedOutput: boolean;
  limits: ImageLimits;
  createdAt: Date;
}

export interface ImageJobQueueAdapter {
  enqueue(job: ImageJob): Promise<{ accepted: boolean; jobId: string }>;
  cancel(jobId: string): Promise<boolean>;
}

export interface DnsResolutionAdapter {
  resolveAll(hostname: string): Promise<readonly string[]>;
}

export interface ImageOperationDefinition {
  name: ImageOperation;
  group: string;
  animatedOutput: boolean;
  provider?: "background-removal" | "ocr";
}
const INPUT_PRIORITY: Record<InputKind, number> = {
  attachment: 0,
  "argument-url": 1,
  "mentioned-avatar": 2,
  emoji: 3,
  reply: 4,
  "recent-channel": 5,
  "caller-avatar": 6,
};
const ANIMATED = new Set<ImageOperation>([
  "spin",
  "shake",
  "bounce",
  "pulse",
  "wobble",
  "rain",
  "scroll",
  "zoom",
  "boom",
  "petpet",
  "togif",
  "speed",
  "reverse",
]);

export const IMAGE_OPERATION_CATALOGUE: readonly ImageOperationDefinition[] = (
  [
    ["grayscale", "colour"],
    ["invert", "colour"],
    ["sepia", "colour"],
    ["tint", "colour"],
    ["saturate", "colour"],
    ["brightness", "colour"],
    ["contrast", "colour"],
    ["hue", "colour"],
    ["posterize", "colour"],
    ["threshold", "colour"],
    ["duotone", "colour"],
    ["blur", "blur-sharpen"],
    ["motionblur", "blur-sharpen"],
    ["sharpen", "blur-sharpen"],
    ["pixelate", "blur-sharpen"],
    ["mosaic", "blur-sharpen"],
    ["bulge", "distort"],
    ["pinch", "distort"],
    ["swirl", "distort"],
    ["wave", "distort"],
    ["fisheye", "distort"],
    ["stretch", "distort"],
    ["squish", "distort"],
    ["liquify", "distort"],
    ["magik", "distort"],
    ["flip", "geometry"],
    ["flop", "geometry"],
    ["rotate", "geometry"],
    ["resize", "geometry"],
    ["crop", "geometry"],
    ["square", "geometry"],
    ["circle", "geometry"],
    ["mirror", "geometry"],
    ["tile", "geometry"],
    ["deepfry", "stylise"],
    ["jpeg", "stylise"],
    ["emboss", "stylise"],
    ["edges", "stylise"],
    ["sketch", "stylise"],
    ["oil", "stylise"],
    ["halftone", "stylise"],
    ["glitch", "stylise"],
    ["ascii", "stylise"],
    ["vaporwave", "stylise"],
    ["night", "stylise"],
    ["thermal", "stylise"],
    ["caption", "text"],
    ["meme", "text"],
    ["speechbubble", "text"],
    ["watermark", "text"],
    ["label", "text"],
    ["border", "frames"],
    ["frame", "frames"],
    ["overlay", "frames"],
    ["rainbow", "frames"],
    ["flag", "frames"],
    ["spin", "animated"],
    ["shake", "animated"],
    ["bounce", "animated"],
    ["pulse", "animated"],
    ["wobble", "animated"],
    ["rain", "animated"],
    ["scroll", "animated"],
    ["zoom", "animated"],
    ["boom", "animated"],
    ["petpet", "animated"],
    ["blend", "combine"],
    ["sidebyside", "combine"],
    ["collage", "combine"],
    ["togif", "convert"],
    ["topng", "convert"],
    ["towebp", "convert"],
    ["speed", "convert"],
    ["reverse", "convert"],
    ["frames", "convert"],
    ["removebg", "convert"],
    ["palette", "inspect"],
    ["dominant", "inspect"],
    ["imageinfo", "inspect"],
    ["ocr", "inspect"],
  ] as readonly (readonly [ImageOperation, string])[]
).map(([name, group]) => ({
  name,
  group,
  animatedOutput: ANIMATED.has(name),
  ...(name === "removebg"
    ? { provider: "background-removal" as const }
    : name === "ocr"
      ? { provider: "ocr" as const }
      : {}),
}));

export const DEFAULT_IMAGE_LIMITS: ImageLimits = {
  maxBytes: 20 * 1024 * 1024,
  maxPixels: 40_000_000,
  maxFrames: 300,
  maxOutputBytes: 25 * 1024 * 1024,
  maxAnimatedFlashHz: 3,
};

export function resolveImageInput(
  candidates: readonly ImageInputCandidate[],
  recentChannelAllowed: boolean,
): ImageInputCandidate | undefined {
  return candidates
    .filter((candidate) => candidate.kind !== "recent-channel" || recentChannelAllowed)
    .filter((candidate) => candidate.kind !== "mentioned-avatar" || !candidate.authorOptedOut)
    .slice()
    .sort((left, right) => INPUT_PRIORITY[left.kind] - INPUT_PRIORITY[right.kind])[0];
}

export function validateImageMetadata(
  input: Pick<ImageInputCandidate, "bytes" | "width" | "height" | "frames">,
  limits: ImageLimits,
): { valid: true } | { valid: false; reason: string } {
  if (input.bytes !== undefined && input.bytes > limits.maxBytes) {
    return { valid: false, reason: "The image exceeds the byte limit." };
  }
  if (input.frames !== undefined && input.frames > limits.maxFrames) {
    return { valid: false, reason: "The image has too many frames." };
  }
  if (input.width !== undefined && input.height !== undefined) {
    const frameCount = input.frames ?? 1;
    const pixelCount = input.width * input.height * frameCount;
    if (input.width < 1 || input.height < 1 || pixelCount > limits.maxPixels) {
      return { valid: false, reason: "The image exceeds the safe pixel limit." };
    }
  }
  return { valid: true };
}

export function isObviouslyPrivateHostname(hostname: string): boolean {
  const normalized = hostname
    .toLowerCase()
    .replace(/^\[|\]$/g, "")
    .replace(/\.$/, "");
  if (
    normalized === "localhost" ||
    normalized.endsWith(".localhost") ||
    normalized.endsWith(".local") ||
    normalized === "metadata.google.internal"
  ) {
    return true;
  }
  if (normalized.includes(":")) {
    if (normalized.startsWith("::ffff:")) {
      const mapped = normalized.slice("::ffff:".length);
      if (mapped.includes(".")) {
        return isPrivateIpv4(mapped);
      }
      const halves = mapped.split(":").slice(-2);
      if (halves.length === 2 && halves.every((value) => /^[0-9a-f]{1,4}$/u.test(value))) {
        const high = Number.parseInt(halves[0]!, 16);
        const low = Number.parseInt(halves[1]!, 16);
        return isPrivateIpv4Octets([high >> 8, high & 0xff, low >> 8, low & 0xff]);
      }
    }
    return (
      normalized === "::1" ||
      normalized === "::" ||
      normalized.startsWith("fc") ||
      normalized.startsWith("fd") ||
      normalized.startsWith("fe8") ||
      normalized.startsWith("fe9") ||
      normalized.startsWith("fea") ||
      normalized.startsWith("feb") ||
      normalized.startsWith("ff")
    );
  }
  return isPrivateIpv4(normalized);
}

export function assertSafeResolvedImageUrl(
  rawUrl: string,
  resolvedAddresses: readonly string[],
): URL {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new Error("Image URL is invalid.");
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new Error("Only HTTP and HTTPS image URLs are allowed.");
  }
  if (url.username || url.password) {
    throw new Error("Image URLs may not contain credentials.");
  }
  if (isObviouslyPrivateHostname(url.hostname)) {
    throw new Error("Private image addresses are not allowed.");
  }
  if (resolvedAddresses.length === 0 || resolvedAddresses.some(isObviouslyPrivateHostname)) {
    throw new Error("The image URL did not resolve to a public address.");
  }
  return url;
}

export function makeImageJob(
  input: {
    id: string;
    botId: string;
    guildId: string;
    requestedBy: string;
    operation: ImageOperation;
    sourceObjectKey: string;
    parameters?: Readonly<Record<string, string | number | boolean>>;
    createdAt: Date;
  },
  limits: ImageLimits,
): ImageJob {
  const definition = IMAGE_OPERATION_CATALOGUE.find(
    (operation) => operation.name === input.operation,
  );
  if (!definition) {
    throw new Error(`Unknown image operation: ${input.operation}`);
  }
  return {
    id: input.id,
    botId: input.botId,
    guildId: input.guildId,
    requestedBy: input.requestedBy,
    operation: input.operation,
    sourceObjectKey: input.sourceObjectKey,
    parameters: { ...(input.parameters ?? {}) },
    animatedOutput: definition.animatedOutput,
    limits: { ...limits },
    createdAt: new Date(input.createdAt),
  };
}

export class ImageSubmissionLimiter {
  private readonly entries = new Map<string, number[]>();
  private readonly perMinute: number;
  private readonly concurrent: number;
  private readonly activeByGuild = new Map<string, number>();

  constructor(perMinute: number, concurrent: number) {
    this.perMinute = perMinute;
    this.concurrent = concurrent;
  }

  acquire(memberId: string, guildId: string, nowMs: number): { allowed: boolean; reason?: string } {
    const recent = (this.entries.get(memberId) ?? []).filter((time) => time > nowMs - 60_000);
    if (recent.length >= this.perMinute) {
      return { allowed: false, reason: "The per-user image rate limit was reached." };
    }
    const active = this.activeByGuild.get(guildId) ?? 0;
    if (active >= this.concurrent) {
      return { allowed: false, reason: "The server image worker limit was reached." };
    }
    recent.push(nowMs);
    this.entries.set(memberId, recent);
    this.activeByGuild.set(guildId, active + 1);
    return { allowed: true };
  }

  release(guildId: string): void {
    this.activeByGuild.set(guildId, Math.max(0, (this.activeByGuild.get(guildId) ?? 1) - 1));
  }
}

function isPrivateIpv4(hostname: string): boolean {
  const parts = hostname.split(".");
  if (parts.length !== 4 || parts.some((part) => !/^\d{1,3}$/.test(part))) {
    return false;
  }
  const octets = parts.map(Number);
  if (octets.some((octet) => octet > 255)) {
    return false;
  }
  return isPrivateIpv4Octets(octets);
}

function isPrivateIpv4Octets(octets: readonly number[]): boolean {
  const [a, b] = octets;
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && (b ?? 0) >= 64 && (b ?? 0) <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && (b ?? 0) >= 16 && (b ?? 0) <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0) ||
    (a === 198 && (b === 18 || b === 19)) ||
    (a ?? 0) >= 224
  );
}
