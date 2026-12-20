export * from "./builders.js";
export * from "./clock.js";
export * from "./gateway.js";
export * from "./model.js";
export * from "./rest.js";

import { ManualClock } from "./clock.js";
import { MockGateway } from "./gateway.js";
import { createHierarchyScenario } from "./builders.js";
import { MockRest } from "./rest.js";

export class DiscordTestHarness {
  readonly clock = new ManualClock(new Date("2026-01-01T00:00:00.000Z"));
  readonly gateway = new MockGateway();
  readonly model;
  readonly rest;

  constructor() {
    this.model = createHierarchyScenario().model;
    this.rest = new MockRest(this.model, this.clock);
  }
}
