import type { ScriptContext } from "./types.js";
import { lookupVariable } from "./variables.js";

const CONDITIONAL_PATTERN = /\{(if\s+[^}]+|elseif\s+[^}]+|else|\/if)\}/gu;
const MAX_CONDITIONAL_DEPTH = 10;

export function evaluateConditionals(source: string, context: ScriptContext, depth = 0): string {
  if (depth > MAX_CONDITIONAL_DEPTH) {
    throw new Error(`Conditionals may not nest more than ${MAX_CONDITIONAL_DEPTH} levels.`);
  }

  const openPattern = /\{if\s+([^}]+)\}/u;
  const opening = openPattern.exec(source);
  if (!opening || opening.index === undefined) {
    return source;
  }

  const match = findMatchingConditional(source, opening.index, opening[0].length);
  const selected = chooseBranch(match.inner, match.boundaries, context);
  const before = source.slice(0, opening.index);
  const after = source.slice(match.end);
  const rendered = `${before}${evaluateConditionals(selected, context, depth + 1)}${after}`;
  return evaluateConditionals(rendered, context, depth);
}

interface ConditionalMatch {
  inner: string;
  end: number;
  boundaries: readonly BranchBoundary[];
}

interface BranchBoundary {
  kind: "if" | "elseif" | "else";
  expression: string;
  start: number;
  end: number;
}

function findMatchingConditional(
  source: string,
  openingIndex: number,
  openingLength: number,
): ConditionalMatch {
  CONDITIONAL_PATTERN.lastIndex = openingIndex;
  let nesting = 0;
  const boundaries: BranchBoundary[] = [];

  while (true) {
    const token = CONDITIONAL_PATTERN.exec(source);
    if (!token || token.index === undefined) {
      throw new Error("A conditional is missing its {/if} closing part.");
    }

    const full = token[0];
    const body = token[1] ?? "";
    if (body.startsWith("if ")) {
      if (token.index === openingIndex) {
        boundaries.push({
          kind: "if",
          expression: body.slice(3),
          start: token.index,
          end: token.index + full.length,
        });
      }
      nesting += 1;
      continue;
    }
    if (body === "/if") {
      nesting -= 1;
      if (nesting === 0) {
        return {
          inner: source.slice(openingIndex + openingLength, token.index),
          end: token.index + full.length,
          boundaries: boundaries.map((boundary) => ({
            ...boundary,
            start: boundary.start - openingIndex - openingLength,
            end: boundary.end - openingIndex - openingLength,
          })),
        };
      }
      continue;
    }
    if (nesting === 1) {
      if (body.startsWith("elseif ")) {
        boundaries.push({
          kind: "elseif",
          expression: body.slice(7),
          start: token.index,
          end: token.index + full.length,
        });
      } else if (body === "else") {
        boundaries.push({
          kind: "else",
          expression: "",
          start: token.index,
          end: token.index + full.length,
        });
      }
    }
  }
}

function chooseBranch(
  inner: string,
  boundaries: readonly BranchBoundary[],
  context: ScriptContext,
): string {
  for (let index = 0; index < boundaries.length; index += 1) {
    const branch = boundaries[index];
    if (!branch) {
      continue;
    }
    const nextBoundary = boundaries[index + 1];
    if (branch.kind === "else" || evaluateExpression(branch.expression, context)) {
      return inner.slice(branch.end, nextBoundary?.start ?? inner.length);
    }
  }
  return "";
}

function evaluateExpression(expression: string, context: ScriptContext): boolean {
  const comparison = /^(.+?)\s+(==|!=|>=|<=|>|<|contains|startswith|endswith)\s+(.+)$/u.exec(
    expression.trim(),
  );
  if (!comparison) {
    return isTruthy(resolveOperand(expression.trim(), context));
  }

  const left = resolveOperand(comparison[1]?.trim() ?? "", context);
  const right = resolveOperand(comparison[3]?.trim() ?? "", context);
  const operator = comparison[2];
  switch (operator) {
    case "==":
      return String(left) === String(right);
    case "!=":
      return String(left) !== String(right);
    case ">":
      return Number(left) > Number(right);
    case ">=":
      return Number(left) >= Number(right);
    case "<":
      return Number(left) < Number(right);
    case "<=":
      return Number(left) <= Number(right);
    case "contains":
      return String(left).includes(String(right));
    case "startswith":
      return String(left).startsWith(String(right));
    case "endswith":
      return String(left).endsWith(String(right));
    default:
      return false;
  }
}

function resolveOperand(token: string, context: ScriptContext): unknown {
  const quote = token[0];
  if ((quote === '"' || quote === "'") && token.at(-1) === quote) {
    return token.slice(1, -1);
  }
  if (/^-?\d+(?:\.\d+)?$/u.test(token)) {
    return Number(token);
  }
  if (/^(?:true|yes)$/iu.test(token)) {
    return true;
  }
  if (/^(?:false|no|none|null)$/iu.test(token)) {
    return false;
  }

  return lookupVariable(token, context) ?? token;
}

function isTruthy(value: unknown): boolean {
  if (value === undefined || value === null) {
    return false;
  }
  if (typeof value === "boolean") {
    return value;
  }
  if (typeof value === "number") {
    return value !== 0;
  }
  const normalized = String(value).trim().toLocaleLowerCase();
  return !["", "false", "no", "0", "none", "null"].includes(normalized);
}
