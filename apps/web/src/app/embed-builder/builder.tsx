"use client";

import { useEffect, useMemo, useState } from "react";

import {
  createEmbedScript,
  EMPTY_EMBED_DRAFT,
  type EmbedDraft,
  validateEmbedDraft,
} from "../../lib/embed";

const DRAFT_KEY = "openbotia:embed-draft:v1";

export function EmbedBuilder() {
  const [draft, setDraft] = useState<EmbedDraft>(EMPTY_EMBED_DRAFT);
  const [message, setMessage] = useState("");
  const validation = useMemo(() => validateEmbedDraft(draft), [draft]);
  const script = useMemo(() => createEmbedScript(draft), [draft]);

  useEffect(() => {
    try {
      const stored = localStorage.getItem(DRAFT_KEY);
      if (stored) {
        const parsed: unknown = JSON.parse(stored);
        if (isDraft(parsed)) {
          setDraft(parsed);
        }
      }
    } catch {
      setMessage("The saved browser draft could not be read.");
    }
  }, []);

  useEffect(() => {
    if (draft === EMPTY_EMBED_DRAFT) {
      return;
    }
    try {
      localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
    } catch {
      setMessage("This browser would not save the local draft.");
    }
  }, [draft]);

  async function copyScript(): Promise<void> {
    if (!validation.valid) {
      setMessage("Fix the validation errors before copying the script.");
      return;
    }
    try {
      await navigator.clipboard.writeText(script);
      setMessage("Script copied. Nothing was sent to Discord.");
    } catch {
      setMessage("Clipboard access was refused; select the script manually.");
    }
  }

  function clear(): void {
    setDraft(EMPTY_EMBED_DRAFT);
    localStorage.removeItem(DRAFT_KEY);
    setMessage("Draft cleared from this browser.");
  }

  function update(key: keyof EmbedDraft, value: string): void {
    setDraft((current) => ({ ...current, [key]: value }));
  }

  return (
    <div className="stack--wide">
      <div className="split">
        <section className="panel stack" aria-labelledby="builder-fields">
          <h2 id="builder-fields">Message fields</h2>
          <fieldset>
            <legend>Message mode</legend>
            <label className="checkbox-row">
              <input
                type="radio"
                name="mode"
                value="classic"
                checked={draft.mode === "classic"}
                onChange={() => update("mode", "classic")}
              />
              Classic embed
            </label>
            <label className="checkbox-row">
              <input
                type="radio"
                name="mode"
                value="components-v2"
                checked={draft.mode === "components-v2"}
                onChange={() => update("mode", "components-v2")}
              />
              Components V2
            </label>
          </fieldset>
          <Field
            id="content"
            label="Message content"
            value={draft.content}
            maxLength={2_000}
            error={validation.errors["content"]}
            onChange={(value) => update("content", value)}
            multiline
          />
          <Field
            id="title"
            label="Title"
            value={draft.title}
            maxLength={256}
            error={validation.errors["title"]}
            onChange={(value) => update("title", value)}
          />
          <Field
            id="description"
            label="Description"
            value={draft.description}
            maxLength={4_096}
            error={validation.errors["description"]}
            onChange={(value) => update("description", value)}
            multiline
          />
          <Field
            id="footer"
            label="Footer"
            value={draft.footer}
            maxLength={2_048}
            error={validation.errors["footer"]}
            onChange={(value) => update("footer", value)}
          />
          <div className="actions">
            <button className="button button--primary" type="button" onClick={copyScript}>
              Copy script
            </button>
            <button className="button" type="button" onClick={clear}>
              Clear browser draft
            </button>
          </div>
          <p className="muted" aria-live="polite">
            {message}
          </p>
        </section>
        <section className="panel" aria-labelledby="preview-title">
          <h2 id="preview-title">Preview</h2>
          <p className="muted">
            A lightweight preview only. Discord controls the final rendering, including mentions and
            emoji.
          </p>
          <article className="card">
            {draft.content ? <p>{draft.content}</p> : null}
            {draft.title ? <h3>{draft.title}</h3> : null}
            {draft.description ? <p>{draft.description}</p> : null}
            {draft.footer ? <p className="muted">{draft.footer}</p> : null}
          </article>
        </section>
      </div>
      <section className="panel field" aria-labelledby="output-title">
        <h2 id="output-title">Generated script</h2>
        <label className="sr-only" htmlFor="embed-script">
          Generated Discord message JSON
        </label>
        <textarea id="embed-script" className="code-area" readOnly value={script} />
        <p className="field-help">
          Signed-out drafts stay in this browser. Sending and saving are unavailable until the
          ticket, webhook and scripting services are configured.
        </p>
      </section>
    </div>
  );
}

function Field({
  id,
  label,
  value,
  maxLength,
  error,
  onChange,
  multiline = false,
}: {
  id: string;
  label: string;
  value: string;
  maxLength: number;
  error?: string | undefined;
  onChange(value: string): void;
  multiline?: boolean;
}) {
  const common = {
    id,
    value,
    maxLength,
    "aria-invalid": Boolean(error),
    "aria-describedby": `${id}-help`,
    onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      onChange(event.target.value),
  };
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {multiline ? <textarea {...common} rows={4} /> : <input {...common} type="text" />}
      <p className={error ? "field-error" : "field-help"} id={`${id}-help`}>
        {error ?? `${value.length} / ${maxLength} characters`}
      </p>
    </div>
  );
}

function isDraft(value: unknown): value is EmbedDraft {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const item = value as Record<string, unknown>;
  return (
    (item["mode"] === "classic" || item["mode"] === "components-v2") &&
    ["content", "title", "description", "footer"].every((key) => typeof item[key] === "string")
  );
}
