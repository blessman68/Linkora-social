import http from "http";
import { Pool } from "pg";
import { WsHandle } from "./ws";
import { logger } from "./logger";

export interface GracefulShutdownOptions {
  httpServer: http.Server;
  pgPool: Pool;
  wsHandle: WsHandle;
  abortController: AbortController;
  scoreRefreshStop: () => void;
  detachNotificationDispatcher: () => void;
  closeQueryCache?: () => Promise<void>;
  stopWebhookDispatcher?: () => Promise<void>;
  shutdownTimeoutMs?: number;
  onSignal?: (signal: string) => void;
  shutdownFlag?: { active: boolean };
}

export class GracefulShutdown {
  private readonly httpServer: http.Server;
  private readonly pgPool: Pool;
  private readonly wsHandle: WsHandle;
  private readonly abortController: AbortController;
  private readonly scoreRefreshStop: () => void;
  private readonly detachNotificationDispatcher: () => void;
  private readonly stopWebhookDispatcher?: () => Promise<void>;
  private readonly shutdownTimeoutMs: number;
  private readonly onSignal?: (signal: string) => void;
  private readonly shutdownFlag?: { active: boolean };

  private readonly closeQueryCache?: () => Promise<void>;
  private shutdownPromise?: Promise<void>;
  private inFlightRequests = 0;
  private inFlightResolve: (() => void) | null = null;

  constructor(opts: GracefulShutdownOptions) {
    this.closeQueryCache = opts.closeQueryCache;
    this.httpServer = opts.httpServer;
    this.pgPool = opts.pgPool;
    this.wsHandle = opts.wsHandle;
    this.abortController = opts.abortController;
    this.scoreRefreshStop = opts.scoreRefreshStop;
    this.detachNotificationDispatcher = opts.detachNotificationDispatcher;
    this.stopWebhookDispatcher = opts.stopWebhookDispatcher;
    this.shutdownTimeoutMs = opts.shutdownTimeoutMs ?? 30_000;
    this.onSignal = opts.onSignal;
    this.shutdownFlag = opts.shutdownFlag;

    this.httpServer.on("request", (_req, res) => {
      this.inFlightRequests++;
      const complete = () => {
        res.off("finish", complete);
        res.off("close", complete);
        this.requestComplete();
      };
      res.once("finish", complete);
      res.once("close", complete);
    });
  }

  get isShuttingDown(): boolean {
    return this.shutdownPromise !== undefined;
  }

  get activeRequestCount(): number {
    return this.inFlightRequests;
  }

  private requestComplete(): void {
    this.inFlightRequests--;
    if (this.inFlightRequests === 0 && this.inFlightResolve) {
      this.inFlightResolve();
      this.inFlightResolve = null;
    }
  }

  registerSignals(): void {
    process.on("SIGTERM", () => void this.shutdown("SIGTERM"));
    process.on("SIGINT", () => void this.shutdown("SIGINT"));
  }

  shutdown(signal: string): Promise<void> {
    if (!this.shutdownPromise) {
      if (this.shutdownFlag) this.shutdownFlag.active = true;
      // Publish the promise before any callback can re-enter shutdown.
      this.shutdownPromise = Promise.resolve().then(() => this.drain(signal));
    }
    return this.shutdownPromise;
  }

  private async drain(signal: string): Promise<void> {
    let failed = false;
    const run = async (step: string, handler: () => unknown) => {
      try {
        await handler();
      } catch (err) {
        failed = true;
        logger.error({ step, err }, "Shutdown handler failed");
      }
    };

    const cleanup = async () => {
      await run("signal", () => this.onSignal?.(signal));
      await run("scores", this.scoreRefreshStop);
      await run("notifications", this.detachNotificationDispatcher);
      const webhooks = run("webhooks", () => this.stopWebhookDispatcher?.());
      await run("events", () => this.abortController.abort());
      await run("http", () => this.httpServer.close());
      const sockets = run("websockets", () => this.wsHandle.close());
      const requests = new Promise<void>((resolve) => {
        if (this.inFlightRequests === 0) resolve();
        else this.inFlightResolve = resolve;
      });
      await Promise.all([requests, sockets, webhooks]);
      await run("cache", () => this.closeQueryCache?.());
      await run("postgres", () => this.pgPool.end());
    };

    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("Shutdown timed out")), this.shutdownTimeoutMs);
    });
    try {
      await Promise.race([cleanup(), timeout]);
      logger.info({ signal, failed }, "Shutdown complete");
    } catch (err) {
      failed = true;
      logger.error({ signal, err }, "Shutdown timed out, forcing exit");
    } finally {
      clearTimeout(timer);
    }
    process.exit(failed ? 1 : 0);
  }
}
