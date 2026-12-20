export class ManualClock {
  private current: number;

  constructor(now: Date | number = new Date()) {
    this.current = typeof now === "number" ? now : now.getTime();
  }

  now(): Date {
    return new Date(this.current);
  }

  set(now: Date | number): void {
    this.current = typeof now === "number" ? now : now.getTime();
  }

  advance(milliseconds: number): Date {
    if (!Number.isFinite(milliseconds) || milliseconds < 0) {
      throw new Error("Clock advances must be non-negative finite numbers.");
    }
    this.current += milliseconds;
    return this.now();
  }
}
