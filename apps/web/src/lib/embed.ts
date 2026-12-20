export type EmbedMode = "classic" | "components-v2";

export interface EmbedDraft {
  mode: EmbedMode;
  content: string;
  title: string;
  description: string;
  footer: string;
}

export interface EmbedValidation {
  errors: Record<string, string>;
  valid: boolean;
}

export const EMPTY_EMBED_DRAFT: EmbedDraft = {
  mode: "classic",
  content: "",
  title: "",
  description: "",
  footer: "",
};

export function validateEmbedDraft(draft: EmbedDraft): EmbedValidation {
  const errors: Record<string, string> = {};
  if (draft.content.length > 2_000) {
    errors["content"] = "Discord message content is limited to 2,000 characters.";
  }
  if (draft.title.length > 256) {
    errors["title"] = "An embed title is limited to 256 characters.";
  }
  if (draft.description.length > 4_096) {
    errors["description"] = "An embed description is limited to 4,096 characters.";
  }
  if (draft.footer.length > 2_048) {
    errors["footer"] = "An embed footer is limited to 2,048 characters.";
  }
  if (
    draft.mode === "classic" &&
    draft.title.length + draft.description.length + draft.footer.length > 6_000
  ) {
    errors["description"] = "The combined embed text must stay within 6,000 characters.";
  }
  if (
    draft.mode === "components-v2" &&
    draft.content.length + draft.title.length + draft.description.length + draft.footer.length >
      4_000
  ) {
    errors["content"] = "Components V2 messages are limited to 4,000 characters.";
  }
  if (!draft.content && !draft.title && !draft.description && !draft.footer) {
    errors["content"] = "Add text before creating a message script.";
  }
  return { errors, valid: Object.keys(errors).length === 0 };
}

export function createEmbedScript(draft: EmbedDraft): string {
  if (draft.mode === "components-v2") {
    return JSON.stringify(
      {
        flags: 32_768,
        components: [
          {
            type: 17,
            components: [
              ...(draft.content ? [{ type: 10, content: draft.content }] : []),
              ...(draft.title ? [{ type: 10, content: `## ${draft.title}` }] : []),
              ...(draft.description ? [{ type: 10, content: draft.description }] : []),
              ...(draft.footer ? [{ type: 10, content: `-# ${draft.footer}` }] : []),
            ],
          },
        ],
      },
      null,
      2,
    );
  }
  return JSON.stringify(
    {
      content: draft.content || undefined,
      embeds: [
        {
          title: draft.title || undefined,
          description: draft.description || undefined,
          footer: draft.footer ? { text: draft.footer } : undefined,
        },
      ],
    },
    null,
    2,
  );
}
