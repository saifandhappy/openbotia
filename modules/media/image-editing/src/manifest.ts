import { z } from "zod";

import type { CommandContext, ModuleManifest } from "@openbotia/core";

import { DEFAULT_IMAGE_LIMITS } from "./service.js";
import type { OptionalImageProvider } from "./service.js";

const text = (key: string, fallback: string) => ({ key, fallback });

async function imageStatus(context: CommandContext) {
  const configured = context.services["mediaQueueAvailable"] === true;
  return {
    content: configured
      ? "Image jobs are available through the media queue."
      : "Image editing is not configured: no media worker queue is available.",
    ephemeral: true,
  };
}

async function ocrStatus(context: CommandContext) {
  const provider = context.services["ocrProvider"] as OptionalImageProvider | undefined;
  return {
    content:
      context.services["mediaQueueAvailable"] === true && provider?.configured()
        ? "OCR is configured and will run through the media queue."
        : "OCR is not configured: the media queue and an operator API provider are required.",
    ephemeral: true,
  };
}

export const imageEditingManifest: ModuleManifest = {
  id: "image-editing",
  name: text("modules.imageEditing.name", "Image editing"),
  description: text(
    "modules.imageEditing.description",
    "Queue-based image operations in isolated media workers.",
  ),
  defaultEnabled: false,
  retention: {
    category: "transient media jobs",
    stores: "none",
    retention:
      "Input and output media are discarded after reply delivery; operational job state is short-lived.",
  },
  commands: [
    {
      path: ["image", "blur"],
      aliases: ["blur"],
      summary: text("commands.image.blur.summary", "Blur an image."),
      description: text(
        "commands.image.blur.description",
        "Submits a bounded image job to the media worker.",
      ),
      scope: "guild",
      cooldownMs: 5_000,
      handler: imageStatus,
    },
    {
      path: ["image", "grayscale"],
      aliases: ["grayscale"],
      summary: text("commands.image.grayscale.summary", "Convert an image to grayscale."),
      description: text("commands.image.grayscale.description", "Queues a grayscale operation."),
      scope: "guild",
      cooldownMs: 5_000,
      handler: imageStatus,
    },
    {
      path: ["image", "ocr"],
      summary: text("commands.image.ocr.summary", "Read text from an image."),
      description: text("commands.image.ocr.description", "Requires a configured OCR provider."),
      scope: "guild",
      cooldownMs: 10_000,
      handler: ocrStatus,
    },
  ],
  settings: [
    {
      key: "image_editing.enabled",
      type: "boolean",
      schema: z.boolean(),
      defaultValue: false,
      label: text("settings.imageEditing.enabled.label", "Enable image editing"),
      help: text(
        "settings.imageEditing.enabled.help",
        "Requires a configured isolated media worker.",
      ),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "image_editing.recent_channel_image",
      type: "boolean",
      schema: z.boolean(),
      defaultValue: false,
      label: text("settings.imageEditing.recent.label", "Use recent channel images"),
      help: text("settings.imageEditing.recent.help", "Allows a recent image as a fallback input."),
      scope: "guild",
      permission: "manage_server",
    },
    {
      key: "image_editing.input_max_bytes",
      type: "number",
      schema: z.number().int().min(1).max(DEFAULT_IMAGE_LIMITS.maxBytes),
      defaultValue: 20 * 1024 * 1024,
      label: text("settings.imageEditing.maxBytes.label", "Maximum input bytes"),
      help: text(
        "settings.imageEditing.maxBytes.help",
        "Rejects larger inputs before worker enqueue.",
      ),
      scope: "guild",
      permission: "manage_server",
    },
  ],
};
