import { z } from "zod";

import type { CommandContext, ModuleManifest } from "@openbotia/core";

import { usernameTrackingAvailable } from "./service.js";
import type { UsernamePolicy } from "./service.js";

const text = (key: string, fallback: string) => ({ key, fallback });
const DEFAULT_POLICY: UsernamePolicy = {
  policyReviewApproved: false,
  trackerEnabled: false,
  recordNameHistory: false,
  recordAvatarHistory: false,
  minimumDelayMs: 2 * 60_000,
  maximumDelayMs: 5 * 60_000,
};

async function trackerStatus(context: CommandContext) {
  const policy: UsernamePolicy = {
    ...DEFAULT_POLICY,
    policyReviewApproved: context.services["usernamePolicyApproved"] === true,
  };
  return {
    content: usernameTrackingAvailable(policy)
      ? "Username tracking is enabled by policy and operator switches."
      : "Username and avatar tracking is off until policy review and explicit switches.",
    ephemeral: true,
  };
}

export const usernameTrackingManifest: ModuleManifest = {
  id: "username-tracking",
  name: text("modules.usernameTracking.name", "Username tracking"),
  description: text(
    "modules.usernameTracking.description",
    "Policy-gated dropped-name feeds and opt-in personal history controls.",
  ),
  defaultEnabled: false,
  retention: {
    category: "name and avatar history",
    stores: "operational",
    retention: "Off by default; opt-out or clear immediately deletes personal rows and avatars.",
  },
  commands: [
    {
      path: ["tracker", "usernames"],
      summary: text("commands.tracker.usernames.summary", "Configure a dropped-name channel."),
      description: text(
        "commands.tracker.usernames.description",
        "Posts only the freed value after a delay.",
      ),
      scope: "guild",
      permission: "manage_server",
      cooldownMs: 10_000,
      handler: trackerStatus,
    },
    {
      path: ["names", "show"],
      aliases: ["names"],
      summary: text("commands.names.summary", "Show opted-in name history."),
      description: text(
        "commands.names.description",
        "Requires an instance policy switch and member opt-in.",
      ),
      scope: "guild",
      cooldownMs: 5_000,
      handler: trackerStatus,
    },
    {
      path: ["names", "clear"],
      summary: text("commands.names.clear.summary", "Clear one's own history."),
      description: text(
        "commands.names.clear.description",
        "Deletes stored name and avatar history.",
      ),
      scope: "both",
      cooldownMs: 5_000,
      handler: trackerStatus,
    },
  ],
  settings: [
    {
      key: "username_tracking.policy.review_approved",
      type: "boolean",
      schema: z.boolean(),
      defaultValue: false,
      sensitive: true,
      label: text("settings.usernameTracking.review.label", "Tracking policy approved"),
      help: text(
        "settings.usernameTracking.review.help",
        "Instance attestation for cross-server identity tracking.",
      ),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "username_tracking.name_history",
      type: "boolean",
      schema: z.boolean(),
      defaultValue: false,
      label: text("settings.usernameTracking.names.label", "Record name history"),
      help: text(
        "settings.usernameTracking.names.help",
        "Still requires each member's explicit opt-in.",
      ),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "username_tracking.avatar_history",
      type: "boolean",
      schema: z.boolean(),
      defaultValue: false,
      label: text("settings.usernameTracking.avatars.label", "Record avatar history"),
      help: text(
        "settings.usernameTracking.avatars.help",
        "Requires object storage and explicit member opt-in.",
      ),
      scope: "guild",
      permission: "manage_server",
    },
  ],
};
