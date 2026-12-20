export interface ScriptContext {
  variables?: Readonly<Record<string, unknown>>;
  includes?: Readonly<Record<string, string>>;
  now?: Date;
}

export interface RenderedEmbed {
  title?: string;
  description?: string;
  url?: string;
  color?: number;
  timestamp?: string;
  author?: {
    name: string;
    iconUrl?: string;
    url?: string;
  };
  footer?: {
    text: string;
    iconUrl?: string;
  };
  thumbnail?: { url: string };
  image?: { url: string };
  fields?: Array<{
    name: string;
    value: string;
    inline?: boolean;
  }>;
}

export interface RenderedButton {
  type: "button";
  label: string;
  target: string;
  style: "link" | "primary" | "secondary" | "success" | "danger";
  emoji?: string;
  disabled?: boolean;
}

export interface RenderedActionRow {
  type: "action-row";
  components: Array<RenderedButton | RenderedSelectComponent>;
}

export interface RenderedTextComponent {
  type: "text";
  content: string;
}

export interface RenderedSeparatorComponent {
  type: "separator";
}

export interface RenderedGalleryComponent {
  type: "gallery";
  urls: string[];
}

export interface RenderedSelectOption {
  label: string;
  value: string;
  description?: string;
  emoji?: string;
}

export interface RenderedSelectComponent {
  type: "select";
  id: string;
  placeholder?: string;
  options: RenderedSelectOption[];
}

export interface RenderedSectionComponent {
  type: "section";
  components: Array<RenderedTextComponent | RenderedButton | RenderedGalleryComponent>;
}

export interface RenderedContainerComponent {
  type: "container";
  accentColor?: number;
  components: RenderedComponent[];
}

export type RenderedComponent =
  | RenderedActionRow
  | RenderedButton
  | RenderedTextComponent
  | RenderedSeparatorComponent
  | RenderedGalleryComponent
  | RenderedContainerComponent
  | RenderedSelectComponent
  | RenderedSectionComponent;

export interface RenderedMessage {
  content?: string;
  embeds?: RenderedEmbed[];
  components?: RenderedComponent[];
  deleteAfterSeconds?: number;
  mode: "classic" | "components-v2";
}

export interface ScriptValidationIssue {
  part: string;
  message: string;
}

export interface ScriptValidationResult {
  valid: boolean;
  issues: readonly ScriptValidationIssue[];
  message?: RenderedMessage;
}

export class ScriptValidationError extends Error {
  readonly issues: readonly ScriptValidationIssue[];

  constructor(issues: readonly ScriptValidationIssue[]) {
    super(issues.map((issue) => `${issue.part}: ${issue.message}`).join("; "));
    this.name = "ScriptValidationError";
    this.issues = issues;
  }
}
