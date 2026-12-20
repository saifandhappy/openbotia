import { useEffect, useState } from "react";

import type { JsonValue, OpenBotiaClient, SettingValueResponse, WebSetting } from "@openbotia/sdk";
import { settingFieldModel, type SettingFieldModel } from "@openbotia/web";

import { errorMessage } from "../../../lib/api";

export function SettingEditor({
  client,
  guildId,
  setting,
}: {
  client: OpenBotiaClient;
  guildId: string;
  setting: WebSetting;
}) {
  const [response, setResponse] = useState<SettingValueResponse>();
  const [value, setValue] = useState<JsonValue>(setting.defaultValue ?? null);
  const [jsonText, setJsonText] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const model = settingFieldModel(setting);
  const controlId = `setting-${setting.key.replaceAll(/[^a-zA-Z0-9_-]/g, "-")}`;

  useEffect(() => {
    const controller = new AbortController();
    void client
      .setting(guildId, setting.key, controller.signal)
      .then((result) => {
        setResponse(result);
        setValue(result.value);
        if (model.kind === "json") {
          setJsonText(JSON.stringify(result.value, null, 2));
        }
      })
      .catch((caught: unknown) => {
        if (!controller.signal.aborted) setMessage(errorMessage(caught));
      });
    return () => controller.abort();
  }, [client, guildId, model.kind, setting.key]);

  async function save(): Promise<void> {
    if (!response) {
      return;
    }
    let nextValue = value;
    if (model.kind === "json") {
      try {
        nextValue = JSON.parse(jsonText) as JsonValue;
      } catch {
        setMessage("Enter valid JSON before saving.");
        return;
      }
    }
    // The API validates the registry schema without compiling code in the browser.
    setBusy(true);
    try {
      const saved = await client.updateSetting(guildId, setting.key, {
        value: nextValue,
        expectedVersion: response.version,
      });
      setResponse(saved);
      setValue(saved.value);
      setMessage("Saved. The change is in the audit log.");
    } catch (caught) {
      setMessage(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className="setting-card stack"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <div className="setting-card__top">
        <div>
          <h3>{setting.label}</h3>
          <p className="muted">{setting.help}</p>
        </div>
        <code>{setting.key}</code>
      </div>
      <SettingControl
        id={controlId}
        label={setting.label}
        model={model}
        setting={setting}
        value={value}
        jsonText={jsonText}
        onJsonText={setJsonText}
        onValue={setValue}
      />
      <div className="actions">
        <button
          className="button button--primary"
          type="submit"
          disabled={busy || !response || setting.sensitive}
        >
          {busy ? "Saving…" : "Save setting"}
        </button>
      </div>
      <p className="field-help" aria-live="polite">
        {message || (response ? `Value source: ${response.source}.` : "Loading value…")}
      </p>
    </form>
  );
}

function SettingControl({
  id,
  label,
  model,
  setting,
  value,
  jsonText,
  onJsonText,
  onValue,
}: {
  id: string;
  label: string;
  model: SettingFieldModel;
  setting: WebSetting;
  value: JsonValue;
  jsonText: string;
  onJsonText(value: string): void;
  onValue(value: JsonValue): void;
}) {
  if (model.kind === "secret") {
    return (
      <div className="notice">
        <strong>{label}</strong> is sensitive. Its current value is never returned to the browser.
        Configure it through the encrypted integration.
      </div>
    );
  }
  if (model.kind === "boolean") {
    return (
      <label className="checkbox-row">
        <input
          type="checkbox"
          checked={value === true}
          onChange={(event) => onValue(event.target.checked)}
        />
        {label}
      </label>
    );
  }
  if (model.kind === "choice") {
    return (
      <div className="field">
        <label htmlFor={id}>{label}</label>
        <select
          id={id}
          value={typeof value === "string" ? value : ""}
          onChange={(event) => onValue(event.target.value)}
        >
          {model.choices.map((choice) => (
            <option value={choice} key={choice}>
              {choice}
            </option>
          ))}
        </select>
      </div>
    );
  }
  if (model.kind === "integer" || model.kind === "number") {
    return (
      <div className="field">
        <label htmlFor={id}>{label}</label>
        <input
          id={id}
          type="number"
          step={model.kind === "integer" ? 1 : "any"}
          value={typeof value === "number" ? value : ""}
          min={model.min}
          max={model.max}
          onChange={(event) =>
            onValue(event.target.value === "" ? null : Number(event.target.value))
          }
        />
      </div>
    );
  }
  if (model.kind === "json") {
    return (
      <div className="field">
        <label htmlFor={id}>{label} JSON</label>
        <textarea
          className="code-area"
          id={id}
          value={jsonText}
          onChange={(event) => onJsonText(event.target.value)}
        />
      </div>
    );
  }
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        type={setting.type === "url" ? "url" : "text"}
        value={typeof value === "string" ? value : ""}
        minLength={model.minLength}
        maxLength={model.maxLength}
        onChange={(event) => onValue(event.target.value)}
        aria-describedby={`${id}-help`}
      />
      <p className="field-help" id={`${id}-help`}>
        {setting.help}
      </p>
    </div>
  );
}
