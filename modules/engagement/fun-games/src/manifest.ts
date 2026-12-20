import { z } from "zod";

import type { CommandContext, ModuleManifest } from "@openbotia/core";

const text = (key: string, fallback: string) => ({ key, fallback });

async function funStatus(context: CommandContext) {
  return {
    content:
      context.services["funGamesEnabled"] === true
        ? "Fun and games are enabled."
        : "This optional module is disabled.",
    ephemeral: true,
  };
}

export const funGamesManifest: ModuleManifest = {
  id: "fun-games",
  name: text("modules.funGames.name", "Fun and games"),
  description: text(
    "modules.funGames.description",
    "Deterministic games, interactions, and global pretend-family links.",
  ),
  defaultEnabled: false,
  retention: {
    category: "game and interaction records",
    stores: "operational",
    retention:
      "Completed game outcomes and opt-in family or interaction records remain until deletion.",
  },
  commands: [
    {
      path: ["game", "tictactoe"],
      aliases: ["tictactoe"],
      summary: text("commands.tictactoe.summary", "Start a two-player board game."),
      description: text("commands.tictactoe.description", "One game can run in a channel at once."),
      scope: "guild",
      cooldownMs: 3_000,
      handler: funStatus,
    },
    {
      path: ["game", "rps"],
      aliases: ["rps"],
      summary: text("commands.rps.summary", "Play rock paper scissors."),
      description: text("commands.rps.description", "Both members choose privately."),
      scope: "guild",
      cooldownMs: 3_000,
      handler: funStatus,
    },
    {
      path: ["family"],
      summary: text("commands.family.summary", "Show pretend family links."),
      description: text("commands.family.description", "Shows partner, parent, and child links."),
      scope: "guild",
      cooldownMs: 5_000,
      handler: funStatus,
    },
    {
      path: ["game", "ship"],
      aliases: ["ship"],
      summary: text("commands.ship.summary", "Show a stable pair score."),
      description: text(
        "commands.ship.description",
        "The same pair has the same score for that day.",
      ),
      scope: "guild",
      cooldownMs: 5_000,
      handler: funStatus,
    },
  ],
  settings: [
    {
      key: "fun_games.enabled",
      type: "boolean",
      schema: z.boolean(),
      defaultValue: false,
      label: text("settings.funGames.enabled.label", "Enable fun and games"),
      help: text(
        "settings.funGames.enabled.help",
        "Enables deterministic games and text interactions.",
      ),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "fun_games.family.children_max",
      type: "number",
      schema: z.number().int().min(1).max(25),
      defaultValue: 10,
      label: text("settings.funGames.children.label", "Maximum children"),
      help: text("settings.funGames.children.help", "Maximum child links for one member."),
      scope: "user",
    },
    {
      key: "fun_games.interaction_privacy",
      type: "choice",
      schema: z.enum(["public", "private", "anonymous"]),
      defaultValue: "public",
      label: text("settings.funGames.interactionPrivacy.label", "Interaction privacy"),
      help: text(
        "settings.funGames.interactionPrivacy.help",
        "Controls whether other members see counts.",
      ),
      scope: "member",
    },
  ],
};
