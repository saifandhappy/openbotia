import type { HoneypotActionPlan, HoneypotIncident } from "./honeypot.js";

export type HoneypotIncidentState =
  | Readonly<{ phase: "observed"; incident: HoneypotIncident }>
  | Readonly<{
      phase: "planned";
      incident: HoneypotIncident;
      actions: readonly HoneypotActionPlan[];
    }>
  | Readonly<{
      phase: "confirmed";
      incident: HoneypotIncident;
      actions: readonly HoneypotActionPlan[];
    }>
  | Readonly<{
      phase: "applied";
      incident: HoneypotIncident;
      actions: readonly HoneypotActionPlan[];
    }>
  | Readonly<{
      phase: "failed";
      incident: HoneypotIncident;
      actions: readonly HoneypotActionPlan[];
      error: string;
    }>
  | Readonly<{
      phase: "rolled_back";
      incident: HoneypotIncident;
      actions: readonly HoneypotActionPlan[];
    }>;

export class HoneypotIncidentStateMachine {
  #state: HoneypotIncidentState;

  constructor(incident: HoneypotIncident) {
    this.#state = { phase: "observed", incident: structuredClone(incident) };
  }

  get state(): HoneypotIncidentState {
    return structuredClone(this.#state);
  }

  plan(actions: readonly HoneypotActionPlan[]): readonly HoneypotActionPlan[] {
    if (this.#state.phase !== "observed") {
      throw new Error(`Cannot plan incident actions from phase "${this.#state.phase}".`);
    }
    if (
      actions.length === 0 ||
      actions.some((action) => action.incident.id !== this.#state.incident.id)
    ) {
      throw new Error("Honeypot action plan must contain actions for its own incident.");
    }
    this.#state = {
      phase: "planned",
      incident: this.#state.incident,
      actions: structuredClone(actions),
    };
    return structuredClone(actions);
  }

  confirm(confirmations: Readonly<Record<string, string>>): readonly HoneypotActionPlan[] {
    if (this.#state.phase !== "planned") {
      throw new Error(`Cannot confirm incident actions from phase "${this.#state.phase}".`);
    }
    for (const action of this.#state.actions) {
      if (confirmations[action.id] !== action.guard.confirmation) {
        throw new Error(`Action "${action.id}" was not confirmed.`);
      }
    }
    this.#state = {
      phase: "confirmed",
      incident: this.#state.incident,
      actions: this.#state.actions,
    };
    return structuredClone(this.#state.actions);
  }

  markApplied(): void {
    if (this.#state.phase !== "confirmed") {
      throw new Error(`Cannot apply incident actions from phase "${this.#state.phase}".`);
    }
    this.#state = {
      phase: "applied",
      incident: this.#state.incident,
      actions: this.#state.actions,
    };
  }

  markFailed(error: string): void {
    if (this.#state.phase !== "confirmed") {
      throw new Error(`Cannot fail incident actions from phase "${this.#state.phase}".`);
    }
    this.#state = {
      phase: "failed",
      incident: this.#state.incident,
      actions: this.#state.actions,
      error: error.slice(0, 500),
    };
  }

  rollback(confirmation: string): void {
    if (this.#state.phase !== "applied" && this.#state.phase !== "failed") {
      throw new Error(`Cannot roll back incident actions from phase "${this.#state.phase}".`);
    }
    if (confirmation !== `confirm-rollback:${this.#state.incident.id}`) {
      throw new Error("Honeypot rollback requires its exact confirmation token.");
    }
    this.#state = {
      phase: "rolled_back",
      incident: this.#state.incident,
      actions: this.#state.actions,
    };
  }
}
