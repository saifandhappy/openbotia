import { describe, expect, it } from "vitest";

import { boosterRolesManifest } from "@openbotia/booster-roles";
import { bumpReminderManifest } from "@openbotia/bump-reminder";
import { confessionsManifest } from "@openbotia/confessions";
import { configureManifest } from "@openbotia/configure";
import { CommandRegistry, MemorySettingsStore, SettingsRegistry } from "@openbotia/core";
import type { TextTranslator } from "@openbotia/core";
import { customScriptsManifest } from "@openbotia/custom-scripts";
import { customizationManifest } from "@openbotia/customization";
import { inviteTrackingManifest } from "@openbotia/invite-tracking";
import { levelsManifest } from "@openbotia/levels";
import { reactionRolesManifest } from "@openbotia/reaction-roles";
import { setupManifest } from "@openbotia/setup";
import { starboardManifest } from "@openbotia/starboard";
import { ticketsManifest } from "@openbotia/tickets";
import { vanityManifest } from "@openbotia/vanity";
import { voiceMasterManifest } from "@openbotia/voicemaster";

const manifests = [
  configureManifest,
  customizationManifest,
  customScriptsManifest,
  levelsManifest,
  starboardManifest,
  voiceMasterManifest,
  ticketsManifest,
  confessionsManifest,
  bumpReminderManifest,
  inviteTrackingManifest,
  boosterRolesManifest,
  reactionRolesManifest,
  vanityManifest,
  setupManifest,
];

const translator: TextTranslator = {
  translate(key) {
    return key;
  },
};

describe("server module manifests", () => {
  it("registers original command and settings declarations without collisions", () => {
    const commands = new CommandRegistry().registerModules(manifests);
    const settings = new SettingsRegistry({
      store: new MemorySettingsStore(),
    }).registerModules(manifests);

    expect(commands.moduleManifests()).toHaveLength(manifests.length);
    expect(commands.slashCommands(translator).length).toBeGreaterThan(20);
    expect(settings.definition("levels.stack_rewards")?.defaultValue).toBe(true);
    expect(settings.definition("confessions.review")?.defaultValue).toBe(false);
  });

  it("covers every owned server or roles feature with events and constraints", () => {
    expect(new Set(manifests.map((manifest) => manifest.id)).size).toBe(manifests.length);
    expect(
      manifests.every(
        (manifest) => (manifest.commands?.length ?? 0) > 0 && (manifest.settings?.length ?? 0) > 0,
      ),
    ).toBe(true);
    expect(
      ["starboard", "voicemaster", "tickets", "confessions", "vanity"].every(
        (id) => (manifests.find((manifest) => manifest.id === id)?.events?.length ?? 0) > 0,
      ),
    ).toBe(true);
  });
});
