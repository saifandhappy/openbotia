import { SlashCommandBuilder } from "discord.js";
import type {
  RESTPostAPIChatInputApplicationCommandsJSONBody,
  SlashCommandBooleanOption,
  SlashCommandNumberOption,
  SlashCommandStringOption,
  SlashCommandSubcommandBuilder,
  SlashCommandSubcommandGroupBuilder,
} from "discord.js";

import type { SlashCommandChild, SlashCommandPayload, SlashOption } from "@openbotia/core";

export function buildSlashCommands(
  payloads: readonly SlashCommandPayload[],
): RESTPostAPIChatInputApplicationCommandsJSONBody[] {
  return payloads.map((payload) => {
    const builder = new SlashCommandBuilder()
      .setName(payload.name)
      .setDescription(payload.description)
      .setDMPermission(false);
    for (const child of payload.options) {
      addChild(builder, child);
    }
    for (const option of payload.arguments ?? []) {
      addOption(builder, option);
    }
    return builder.toJSON();
  });
}

function addChild(builder: SlashCommandBuilder, child: SlashCommandChild): void {
  if (child.type === "group") {
    builder.addSubcommandGroup((group) => {
      group.setName(child.name).setDescription(child.description);
      for (const nested of child.options ?? []) {
        if (!("required" in nested) && nested.type === "subcommand") {
          addSubcommand(group, nested);
        }
      }
      return group;
    });
    return;
  }
  addSubcommand(builder, child);
}

function addSubcommand(
  target: SlashCommandBuilder | SlashCommandSubcommandGroupBuilder,
  child: SlashCommandChild,
): void {
  target.addSubcommand((subcommand) => {
    subcommand.setName(child.name).setDescription(child.description);
    for (const option of child.options ?? []) {
      if (!("required" in option)) {
        continue;
      }
      addOption(subcommand, option);
    }
    return subcommand;
  });
}

function addOption(
  builder: SlashCommandBuilder | SlashCommandSubcommandBuilder,
  option: SlashOption,
): SlashCommandBuilder | SlashCommandSubcommandBuilder {
  if (option.type === "number") {
    builder.addNumberOption((numberOption: SlashCommandNumberOption) =>
      configureNumberOption(numberOption, option),
    );
  } else if (option.type === "boolean") {
    builder.addBooleanOption((booleanOption: SlashCommandBooleanOption) =>
      booleanOption
        .setName(option.name)
        .setDescription(option.description)
        .setRequired(option.required),
    );
  } else {
    builder.addStringOption((stringOption: SlashCommandStringOption) =>
      configureStringOption(stringOption, option),
    );
  }
  return builder;
}

function configureStringOption(
  builder: SlashCommandStringOption,
  option: SlashOption,
): SlashCommandStringOption {
  builder.setName(option.name).setDescription(option.description).setRequired(option.required);
  if (option.minLength !== undefined) {
    builder.setMinLength(option.minLength);
  }
  if (option.maxLength !== undefined) {
    // Discord caps string options even when the prefix parser accepts longer text.
    builder.setMaxLength(Math.min(option.maxLength, 6_000));
  }
  if (option.choices) {
    builder.setChoices(...option.choices);
  }
  return builder;
}

function configureNumberOption(
  builder: SlashCommandNumberOption,
  option: SlashOption,
): SlashCommandNumberOption {
  builder.setName(option.name).setDescription(option.description).setRequired(option.required);
  if (option.minValue !== undefined) {
    builder.setMinValue(option.minValue);
  }
  if (option.maxValue !== undefined) {
    builder.setMaxValue(option.maxValue);
  }
  return builder;
}
