import type { IncomingMessage, ServerResponse } from "http";

/** Tracks HTTP requests and WebSocket writes until shutdown can close the pool. */
export class InflightCounter {
  private count = 0;
  private resolvers: Array<() => void> = [];

  trackRequest(req: IncomingMessage, res: ServerResponse): void {
    this.increment();
    const settle = () => {
      req.off("aborted", settle);
      res.off("finish", settle);
      res.off("close", settle);
      this.decrement();
    };
    req.once("aborted", settle);
    res.once("finish", settle);
    res.once("close", settle);
  }

  increment(): void {
    this.count++;
  }

  decrement(): void {
    if (this.count > 0) this.count--;
    if (this.count === 0) {
      const pending = this.resolvers.splice(0);
      for (const resolve of pending) resolve();
    }
  }

  get value(): number {
    return this.count;
  }

  /**
   * Returns a Promise that resolves immediately when the counter is already
   * zero, or as soon as it next reaches zero.
   */
  drain(): Promise<void> {
    if (this.count === 0) return Promise.resolve();
    return new Promise<void>((resolve) => {
      this.resolvers.push(resolve);
    });
  }
}
