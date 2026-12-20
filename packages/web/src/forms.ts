import { Ajv2020, type ErrorObject, type ValidateFunction } from "ajv/dist/2020.js";

import type { JsonValue, WebSetting } from "@openbotia/sdk";

export type SettingFieldKind =
  "boolean" | "integer" | "number" | "choice" | "secret" | "json" | "text";

export interface SettingFieldModel {
  kind: SettingFieldKind;
  required: boolean;
  choices: string[];
  min?: number;
  max?: number;
  minLength?: number;
  maxLength?: number;
}

export interface SettingValidationResult {
  valid: boolean;
  errors: string[];
}

const validators = new Map<string, ValidateFunction>();
const ajv = new Ajv2020({
  allErrors: true,
  strict: true,
  validateFormats: true,
  allowUnionTypes: true,
});
ajv.addFormat("uri", (value: string) => URL.canParse(value));

export function settingFieldModel(setting: WebSetting): SettingFieldModel {
  if (setting.sensitive) {
    return {
      kind: "secret",
      required: false,
      choices: [],
    };
  }
  const schema = setting.schema;
  const choices =
    Array.isArray(schema["enum"]) && schema["enum"].every((item) => typeof item === "string")
      ? (schema["enum"] as string[])
      : [];
  if (choices.length > 0) {
    return baseModel("choice", choices, schema);
  }
  if (schema["type"] === "boolean") {
    return baseModel("boolean", [], schema);
  }
  if (schema["type"] === "integer") {
    return baseModel("integer", [], schema);
  }
  if (schema["type"] === "number") {
    return baseModel("number", [], schema);
  }
  if (schema["type"] === "string" || setting.type === "url") {
    return baseModel("text", [], schema);
  }
  return baseModel("json", [], schema);
}

export function validateWebSetting(setting: WebSetting, value: JsonValue): SettingValidationResult {
  if (setting.sensitive) {
    return { valid: false, errors: ["Sensitive values require the encrypted settings flow."] };
  }
  try {
    const validator = getValidator(setting);
    const valid = Boolean(validator(value));
    return {
      valid,
      errors: valid ? [] : (validator.errors ?? []).map(formatError),
    };
  } catch (error) {
    return {
      valid: false,
      errors: [
        `The generated schema is invalid: ${error instanceof Error ? error.message : String(error)}`,
      ],
    };
  }
}

function getValidator(setting: WebSetting): ValidateFunction {
  const key = `${setting.key}:${JSON.stringify(setting.schema)}`;
  const cached = validators.get(key);
  if (cached) {
    return cached;
  }
  const validator = ajv.compile(setting.schema);
  validators.set(key, validator);
  return validator;
}

function baseModel(
  kind: SettingFieldKind,
  choices: string[],
  schema: Record<string, unknown>,
): SettingFieldModel {
  return {
    kind,
    choices,
    required: schema["default"] === undefined,
    ...(typeof schema["minimum"] === "number" ? { min: schema["minimum"] } : {}),
    ...(typeof schema["maximum"] === "number" ? { max: schema["maximum"] } : {}),
    ...(typeof schema["minLength"] === "number" ? { minLength: schema["minLength"] } : {}),
    ...(typeof schema["maxLength"] === "number" ? { maxLength: schema["maxLength"] } : {}),
  };
}

function formatError(error: ErrorObject): string {
  const field = error.instancePath
    ? `${error.instancePath.replaceAll("/", ".").replace(/^\./, "")}: `
    : "";
  return `${field}${error.message ?? "is invalid"}`;
}
