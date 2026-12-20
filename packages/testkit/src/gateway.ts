export type GatewayListener<T = unknown> = (
  payload: T,
  meta: { partial: boolean; cached: boolean },
) => Promise<void> | void;

export interface EmittedGatewayEvent {
  name: string;
  payload: unknown;
  partial: boolean;
  cached: boolean;
}

export class MockGateway {
  private readonly listeners = new Map<string, Set<GatewayListener>>();
  readonly emitted: EmittedGatewayEvent[] = [];

  on(name: string, listener: GatewayListener): () => void {
    const listeners = this.listeners.get(name) ?? new Set();
    listeners.add(listener);
    this.listeners.set(name, listeners);
    return () => listeners.delete(listener);
  }

  async emit(
    name: string,
    payload: unknown,
    options: { partial?: boolean; cached?: boolean } = {},
  ): Promise<void> {
    const event = {
      name,
      payload,
      partial: options.partial ?? false,
      cached: options.cached ?? true,
    };
    this.emitted.push(event);
    await Promise.all(
      [...(this.listeners.get(name) ?? [])].map((listener) =>
        Promise.resolve(listener(payload, { partial: event.partial, cached: event.cached })),
      ),
    );
  }

  async emitPartial(name: string, payload: unknown): Promise<void> {
    await this.emit(name, payload, { partial: true, cached: false });
  }
}
