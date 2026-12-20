import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";

import type { SessionTokens, TokenVault } from "../domain.js";

export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}

export function sha256(value: string): string {
  return createHash("sha256").update(value).digest("base64url");
}

export function constantTimeEqual(left: string, right: string): boolean {
  const leftBuffer = Buffer.from(left);
  const rightBuffer = Buffer.from(right);
  return leftBuffer.length === rightBuffer.length && timingSafeEqual(leftBuffer, rightBuffer);
}

export class AesGcmTokenVault implements TokenVault {
  private readonly key: Buffer;

  constructor(encodedKey: string) {
    const key = Buffer.from(encodedKey, "base64url");
    if (key.byteLength !== 32) {
      throw new Error("TOKEN_VAULT_KEY must contain exactly 32 random bytes in base64url form.");
    }
    this.key = key;
  }

  async seal(tokens: SessionTokens): Promise<string> {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", this.key, iv);
    const ciphertext = Buffer.concat([
      cipher.update(JSON.stringify(tokens), "utf8"),
      cipher.final(),
    ]);
    return [
      "v1",
      iv.toString("base64url"),
      cipher.getAuthTag().toString("base64url"),
      ciphertext.toString("base64url"),
    ].join(".");
  }

  async open(value: string): Promise<SessionTokens> {
    const [version, ivValue, tagValue, ciphertextValue, extra] = value.split(".");
    if (version !== "v1" || !ivValue || !tagValue || !ciphertextValue || extra !== undefined) {
      throw new Error("The encrypted OAuth token has an invalid format.");
    }
    const iv = Buffer.from(ivValue, "base64url");
    const tag = Buffer.from(tagValue, "base64url");
    if (iv.byteLength !== 12 || tag.byteLength !== 16) {
      throw new Error("The encrypted OAuth token has an invalid format.");
    }
    const decipher = createDecipheriv("aes-256-gcm", this.key, iv);
    decipher.setAuthTag(tag);
    const plaintext = Buffer.concat([
      decipher.update(Buffer.from(ciphertextValue, "base64url")),
      decipher.final(),
    ]).toString("utf8");
    const parsed: unknown = JSON.parse(plaintext);
    assertSessionTokens(parsed);
    return parsed;
  }
}

function assertSessionTokens(value: unknown): asserts value is SessionTokens {
  if (
    typeof value !== "object" ||
    value === null ||
    !("accessToken" in value) ||
    !("refreshToken" in value) ||
    !("expiresAt" in value) ||
    typeof value.accessToken !== "string" ||
    typeof value.refreshToken !== "string" ||
    typeof value.expiresAt !== "number" ||
    !Number.isFinite(value.expiresAt)
  ) {
    throw new Error("The encrypted OAuth token has an invalid payload.");
  }
}

export class UnavailableTokenVault implements TokenVault {
  seal(): Promise<string> {
    return Promise.reject(new Error("OAuth token storage is not configured."));
  }

  open(): Promise<SessionTokens> {
    return Promise.reject(new Error("OAuth token storage is not configured."));
  }
}
