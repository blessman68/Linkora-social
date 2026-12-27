import { randomUUID } from "crypto";
import { context, ROOT_CONTEXT, trace, type SpanContext } from "@opentelemetry/api";

export class PermanentDeliveryError extends Error {
  readonly retryable = false;
}

export interface NotificationQueueJob<T, State = unknown> {
  state?: State;
  id: string;
  payload: T;
  attempts: number;
  enqueuedAt: Date;
  origin?: SpanContext;
}

export interface DeadLetterJob<T, State = unknown> extends NotificationQueueJob<T, State> {
  error: string;
  failedAt: Date;
}

export interface NotificationQueueOptions {
  maxRetries?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  random?: () => number;
  concurrency?: number;
}

export class NotificationQueue<T, State = unknown> {
  private readonly pending: NotificationQueueJob<T, State>[] = [];
  private readonly deadLetters: DeadLetterJob<T, State>[] = [];
  private readonly maxRetries: number;
  private readonly baseDelayMs: number;
  private readonly maxDelayMs: number;
  private readonly random: () => number;
  private readonly concurrency: number;
  private active = 0;
  private accepting = true;
  private drainPromise: Promise<void> | null = null;
  private resolveDrain: (() => void) | null = null;

  constructor(
    private readonly handler: (payload: T, job: NotificationQueueJob<T, State>) => Promise<void>,
    options: NotificationQueueOptions = {}
  ) {
    this.maxRetries = options.maxRetries ?? 3;
    this.baseDelayMs = options.baseDelayMs ?? 1_000;
    this.maxDelayMs = options.maxDelayMs ?? 30_000;
    this.random = options.random ?? Math.random;
    this.concurrency = options.concurrency ?? 1;
  }

  enqueue(payload: T): string {
    if (!this.accepting) throw new Error("Notification queue is shutting down");
    const id = randomUUID();
    const origin = trace.getSpanContext(context.active());
    this.pending.push({ id, payload, attempts: 0, enqueuedAt: new Date(), origin });
    this.pump();
    return id;
  }

  get depth(): number {
    return this.pending.length + this.active;
  }

  getDeadLetters(): readonly DeadLetterJob<T, State>[] {
    return this.deadLetters;
  }

  metricsText(): string {
    return [
      "# HELP notification_queue_depth Number of queued and processing notification jobs",
      "# TYPE notification_queue_depth gauge",
      `notification_queue_depth ${this.depth}`,
      "",
    ].join("\n");
  }

  stopAndDrain(): Promise<void> {
    this.accepting = false;
    if (this.depth === 0) return Promise.resolve();
    if (!this.drainPromise) {
      this.drainPromise = new Promise<void>((resolve) => {
        this.resolveDrain = resolve;
      });
    }
    return this.drainPromise;
  }

  private pump(): void {
    while (this.active < this.concurrency && this.pending.length > 0) {
      const job = this.pending.shift();
      if (!job) continue;
      this.active += 1;
      // A slot may have been freed by a different request. Never inherit its context.
      const parent = job.origin ? trace.setSpanContext(ROOT_CONTEXT, job.origin) : ROOT_CONTEXT;
      void context.with(parent, () => this.process(job)).finally(() => {
        this.active -= 1;
        this.pump();
        if (!this.accepting && this.depth === 0) {
          this.resolveDrain?.();
          this.resolveDrain = null;
          this.drainPromise = null;
        }
      });
    }
  }

  private async process(job: NotificationQueueJob<T, State>): Promise<void> {
    let lastError = "Unknown notification delivery error";
    for (let attempt = 1; attempt <= this.maxRetries + 1; attempt += 1) {
      job.attempts = attempt;
      try {
        await this.handler(job.payload, job);
        return;
      } catch (error) {
        lastError = error instanceof Error ? error.message : String(error);
        if (error instanceof PermanentDeliveryError) break;
        if (attempt <= this.maxRetries) {
          // Full jitter across the capped exponential window, in whole milliseconds.
          const cap = Math.min(this.maxDelayMs, this.baseDelayMs * 2 ** (attempt - 1));
          const delay = Math.min(cap, Math.floor(this.random() * (cap + 1)));
          await new Promise<void>((resolve) => setTimeout(resolve, delay));
        }
      }
    }

    this.deadLetters.push({ ...job, error: lastError, failedAt: new Date() });
    console.error(
      JSON.stringify({
        level: "error",
        event: "notification_dead_lettered",
        jobId: job.id,
        attempts: job.attempts,
        error: lastError,
      })
    );
  }
}