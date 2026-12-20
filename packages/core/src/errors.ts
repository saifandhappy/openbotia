export class OpenBotiaError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "OpenBotiaError";
  }
}

export class CommandInputError extends OpenBotiaError {
  readonly commandName: string;

  constructor(message: string, commandName: string) {
    super(message);
    this.name = "CommandInputError";
    this.commandName = commandName;
  }
}

export class RegistryConflictError extends OpenBotiaError {
  constructor(message: string) {
    super(message);
    this.name = "RegistryConflictError";
  }
}

export class SettingPermissionError extends OpenBotiaError {
  readonly key: string;

  constructor(key: string) {
    super(`You may not change setting "${key}".`);
    this.name = "SettingPermissionError";
    this.key = key;
  }
}

export class SettingValidationError extends OpenBotiaError {
  readonly key: string;
  readonly issues: readonly string[];

  constructor(key: string, issues: readonly string[]) {
    super(`Invalid value for setting "${key}": ${issues.join("; ")}`);
    this.name = "SettingValidationError";
    this.key = key;
    this.issues = issues;
  }
}
