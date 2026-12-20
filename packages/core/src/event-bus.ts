import type { EventContext, EventDefinition, ModuleManifest } from "./manifest.js";

interface RegisteredEvent {
  definition: EventDefinition;
  module: ModuleManifest;
}

export interface EventHandlerFailure {
  event: string;
  moduleId: string;
  error: unknown;
}

export interface EventDispatchResult {
  handled: number;
  failures: readonly EventHandlerFailure[];
}

export type EventFailureHandler = (failure: EventHandlerFailure) => void;

export class EventBus {
  private readonly handlers = new Map<string, RegisteredEvent[]>();
  private readonly onFailure: EventFailureHandler;

  constructor(onFailure: EventFailureHandler = () => undefined) {
    this.onFailure = onFailure;
  }

  registerModules(manifests: Iterable<ModuleManifest>): this {
    for (const manifest of manifests) {
      for (const event of manifest.events ?? []) {
        const handlers = this.handlers.get(event.name) ?? [];
        handlers.push({ definition: event, module: manifest });
        handlers.sort(
          (left, right) =>
            left.definition.order - right.definition.order ||
            left.module.id.localeCompare(right.module.id),
        );
        this.handlers.set(event.name, handlers);
      }
    }
    return this;
  }

  async dispatch(
    name: string,
    event: unknown,
    context: Omit<EventContext, "moduleId">,
  ): Promise<EventDispatchResult> {
    const handlers = this.handlers.get(name) ?? [];
    const failures: EventHandlerFailure[] = [];

    for (const { definition, module } of handlers) {
      try {
        await definition.handler(event, { ...context, moduleId: module.id });
      } catch (error) {
        const failure = { event: name, moduleId: module.id, error };
        failures.push(failure);
        this.onFailure(failure);
      }
    }

    return { handled: handlers.length - failures.length, failures };
  }
}
