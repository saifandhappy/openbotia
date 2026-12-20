export interface OutboundResolution {
  readonly hostname: string;
  readonly addresses: readonly string[];
}

export function validateOutboundUrl(rawUrl: string, resolution: OutboundResolution): URL {
  if (rawUrl.length === 0 || rawUrl.length > 2_048) {
    throw new Error("Outbound URL length is invalid.");
  }
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new Error("Outbound URL is invalid.");
  }
  if (url.protocol !== "https:" || url.username || url.password) {
    throw new Error("Outbound URLs must use HTTPS without credentials.");
  }
  if (
    url.hostname.toLowerCase().endsWith(".local") ||
    url.hostname.toLowerCase() === "localhost" ||
    resolution.hostname.toLowerCase() !== url.hostname.toLowerCase() ||
    resolution.addresses.length === 0
  ) {
    throw new Error("Outbound hostname resolution is invalid or local.");
  }
  if (resolution.addresses.some(isPrivateAddress)) {
    throw new Error("Outbound URL resolves to a private or reserved address.");
  }
  return url;
}

function isPrivateAddress(address: string): boolean {
  const normalized = address.trim().toLowerCase();
  if (normalized.startsWith("::ffff:")) {
    return isPrivateAddress(normalized.slice(7));
  }
  if (
    normalized === "::" ||
    normalized === "::1" ||
    normalized.startsWith("fc") ||
    normalized.startsWith("fd") ||
    normalized.startsWith("fe8") ||
    normalized.startsWith("fe9") ||
    normalized.startsWith("fea") ||
    normalized.startsWith("feb")
  ) {
    return true;
  }
  const octets = normalized.split(".").map(Number);
  if (
    octets.length !== 4 ||
    octets.some((octet) => !Number.isInteger(octet) || octet < 0 || octet > 255)
  ) {
    return true;
  }
  const [a, b] = octets;
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 169 && b === 254) ||
    (a === 172 && b !== undefined && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0) ||
    (a === 198 && (b === 18 || b === 19)) ||
    (a === 100 && b !== undefined && b >= 64 && b <= 127) ||
    (a ?? 256) >= 224
  );
}
