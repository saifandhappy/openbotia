export type AntiraidAction = "kick" | "ban" | "timeout" | "jail";

export interface AntiraidMember {
  readonly id: string;
  readonly joinedAt: number;
  readonly accountCreatedAt: number;
  readonly hasDefaultAvatar: boolean;
  readonly isBot: boolean;
  readonly displayName: string;
  readonly isOwner: boolean;
}

export interface UsernamePattern {
  readonly id: string;
  readonly value: string;
  readonly regex: boolean;
  readonly caseSensitive?: boolean;
}

export interface AntiraidMemberPolicy {
  readonly whitelist: ReadonlySet<string>;
  readonly minimumAccountAgeDays: number;
  readonly accountAgeEnabled: boolean;
  readonly defaultAvatarEnabled: boolean;
  readonly botProtectionEnabled: boolean;
  readonly action: AntiraidAction;
  readonly usernamePatterns: readonly UsernamePattern[];
}

export interface GatedMemberAction {
  readonly id: string;
  readonly memberId: string;
  readonly kind: AntiraidAction;
  readonly reason: "account_age" | "default_avatar" | "username" | "bot" | "raid";
  readonly guard: Readonly<{
    confirmationRequired: true;
    reversible: true;
    confirmation: `confirm:${string}`;
    rollback: "unban" | "invite_restore" | "remove_timeout" | "unjail";
  }>;
}

export type AntiraidMemberDecision =
  | Readonly<{ kind: "allow"; reason: "whitelisted" | "passes" }>
  | Readonly<{ kind: "action"; plan: GatedMemberAction }>;

const rollback = {
  ban: "unban",
  kick: "invite_restore",
  timeout: "remove_timeout",
  jail: "unjail",
} as const;

export function validateUsernamePattern(pattern: UsernamePattern): readonly string[] {
  const errors: string[] = [];
  if (!pattern.id || pattern.value.length === 0) {
    errors.push("pattern id and value are required");
  }
  if (pattern.value.length > 100) {
    errors.push("pattern must be at most 100 characters");
  }
  if (pattern.regex) {
    if (/\(\?[=!<]/.test(pattern.value) || /\\[1-9]/.test(pattern.value)) {
      errors.push("lookarounds and backreferences are not allowed");
    }
    if (/(.{0,20}[+*?][+*?])|(\([^)]*[+*][^)]*\)[+*])/.test(pattern.value)) {
      errors.push("nested or adjacent repetition is not allowed");
    }
    try {
      new RegExp(pattern.value);
    } catch {
      errors.push("pattern is not a valid regular expression");
    }
  }
  return errors;
}

export function evaluateMemberJoin(
  member: AntiraidMember,
  policy: AntiraidMemberPolicy,
): AntiraidMemberDecision {
  assertMemberPolicy(policy);
  if (member.isOwner || policy.whitelist.has(member.id)) {
    return { kind: "allow", reason: "whitelisted" };
  }
  const accountAgeMs = member.joinedAt - member.accountCreatedAt;
  if (
    policy.accountAgeEnabled &&
    accountAgeMs < policy.minimumAccountAgeDays * 24 * 60 * 60 * 1_000
  ) {
    return { kind: "action", plan: memberAction(member, policy.action, "account_age") };
  }
  if (policy.defaultAvatarEnabled && member.hasDefaultAvatar) {
    return { kind: "action", plan: memberAction(member, policy.action, "default_avatar") };
  }
  if (policy.botProtectionEnabled && member.isBot) {
    return { kind: "action", plan: memberAction(member, policy.action, "bot") };
  }
  if (policy.usernamePatterns.some((pattern) => matchesPattern(pattern, member.displayName))) {
    return { kind: "action", plan: memberAction(member, policy.action, "username") };
  }
  return { kind: "allow", reason: "passes" };
}

export function acceptMemberAction(
  plan: GatedMemberAction,
  confirmation: string,
): GatedMemberAction {
  if (confirmation !== plan.guard.confirmation) {
    throw new Error("Antiraid member action requires its exact confirmation token.");
  }
  return plan;
}

export function matchesPattern(pattern: UsernamePattern, subject: string): boolean {
  const errors = validateUsernamePattern(pattern);
  if (errors.length > 0) {
    throw new Error(`Invalid username pattern: ${errors.join("; ")}`);
  }
  if (subject.length > 512) {
    throw new Error("Username subject exceeds the bounded matching input.");
  }
  if (!pattern.regex) {
    const left = pattern.caseSensitive ? subject : subject.toLocaleLowerCase();
    const right = pattern.caseSensitive ? pattern.value : pattern.value.toLocaleLowerCase();
    return left.includes(right);
  }
  const flags = pattern.caseSensitive ? "" : "i";
  return new RegExp(pattern.value, flags).test(subject);
}

function assertMemberPolicy(policy: AntiraidMemberPolicy): void {
  if (
    !Number.isInteger(policy.minimumAccountAgeDays) ||
    policy.minimumAccountAgeDays < 1 ||
    policy.minimumAccountAgeDays > 365
  ) {
    throw new Error("minimumAccountAgeDays must be an integer from 1 to 365.");
  }
  for (const pattern of policy.usernamePatterns) {
    const errors = validateUsernamePattern(pattern);
    if (errors.length > 0) {
      throw new Error(`Invalid username pattern: ${errors.join("; ")}`);
    }
  }
}

function memberAction(
  member: AntiraidMember,
  action: AntiraidAction,
  reason: GatedMemberAction["reason"],
): GatedMemberAction {
  const id = `${member.id}:${member.joinedAt}:${reason}`;
  return {
    id,
    memberId: member.id,
    kind: action,
    reason,
    guard: {
      confirmationRequired: true,
      reversible: true,
      confirmation: `confirm:${id}`,
      rollback: rollback[action],
    },
  };
}
