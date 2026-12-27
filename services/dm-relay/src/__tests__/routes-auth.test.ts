/**
 * Route-scoped auth tests.
 *
 * Verifies that address-ownership / message-signature auth is applied only
 * to the routes that need it (POST /messages, GET /messages/:address) and
 * never to unrelated routes such as health checks — regardless of how the
 * router happens to be mounted.
 */

import http from "http";
import express from "express";
import { Keypair } from "@stellar/stellar-sdk";
import { createRouter } from "../routes";
import { createHealthRouter } from "../routes/health";
import { AuthService } from "../auth";
import { getMaxMessageBytes } from "../validation";
import { Database } from "../database";

function fakeDatabase(overrides: Partial<Database> = {}): Database {
  return {
    getMessages: jest.fn().mockResolvedValue([]),
    getMessagesByRecipient: jest.fn().mockResolvedValue([]),
    insertMessage: jest.fn(),
    ping: jest.fn().mockResolvedValue(undefined),
    ...overrides,
  } as unknown as Database;
}

async function startServer(
  database = fakeDatabase(),
  authService = new AuthService(30)
): Promise<{ url: string; close: () => Promise<void> }> {

  const app = express();
  app.use(express.json());
  app.use("/api", createRouter(database, authService));
  app.use(
    createHealthRouter({
      db: database,
      startTime: Date.now(),
      isStarted: () => true,
      startedAt: () => new Date().toISOString(),
      isShuttingDown: () => false,
    })
  );

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const { port } = server.address() as { port: number };

  return {
    url: `http://127.0.0.1:${port}`,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

describe("route-scoped auth", () => {
  let url: string;
  let close: () => Promise<void>;

  beforeEach(async () => {
    ({ url, close } = await startServer());
  });

  afterEach(async () => {
    await close();
  });

  it("rejects GET /messages/:address without an Authorization header", async () => {
    const address = Keypair.random().publicKey();
    const res = await fetch(`${url}/api/messages/${address}`);
    expect(res.status).toBe(401);
  });

  it("rejects POST /messages without an Authorization-verifiable signature", async () => {
    const sender = Keypair.random().publicKey();
    const recipient = Keypair.random().publicKey();
    const res = await fetch(`${url}/api/messages`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        sender,
        recipient,
        ciphertext_b64: "AAAA",
        message_index: 0,
        timestamp: Math.floor(Date.now() / 1000),
        signature: "00".repeat(64),
      }),
    });
    expect(res.status).toBe(401);
  });

  it("does not require auth for GET /messages/conversation/:conversationId", async () => {
    const conversationId = "a".repeat(64);
    const res = await fetch(`${url}/api/messages/conversation/${conversationId}`);
    expect(res.status).not.toBe(401);
  });

  it("health endpoints require no auth at all", async () => {
    const res = await fetch(`${url}/health/live`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { status: string };
    expect(body.status).toBe("alive");
  });
});

describe("POST /messages decoded ciphertext limit", () => {
  const limit = getMaxMessageBytes();

  it.each(["a", "🌍"])("checks UTF-8 bytes for %s before persistence", async (unit) => {
    const width = Buffer.byteLength(unit, "utf8");
    const exact = unit.repeat(Math.floor(limit / width)) + "a".repeat(limit % width);
    const database = fakeDatabase({
      claimIdempotencyKey: jest.fn().mockResolvedValue({ status: "claimed" }),
      completeIdempotencyKey: jest.fn().mockResolvedValue(undefined),
      insertMessage: jest.fn().mockResolvedValue("message-1"),
    });
    const auth = new AuthService(30);
    jest.spyOn(auth, "verifyMessageAuth").mockReturnValue(true);
    const { url, close } = await startServer(database, auth);
    const send = (text: string) =>
      fetch(`${url}/api/messages`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Idempotency-Key": "00000000-0000-4000-8000-000000000001",
        },
        body: JSON.stringify({
          sender: Keypair.fromRawEd25519Seed(Buffer.alloc(32, 1)).publicKey(),
          recipient: Keypair.fromRawEd25519Seed(Buffer.alloc(32, 2)).publicKey(),
          ciphertext_b64: Buffer.from(text, "utf8").toString("base64"),
          message_index: 0,
          timestamp: 1700000000,
          signature: "00".repeat(64),
        }),
      });

    try {
      const oversized = await send(exact + "a");
      expect(oversized.status).toBe(400);
      expect(await oversized.json()).toMatchObject({
        error: {
          code: "VALIDATION_ERROR",
          details: [{
            path: ["ciphertext_b64"],
            message: `Ciphertext size exceeds maximum allowed size of ${limit} bytes`,
          }],
        },
      });
      expect(database.claimIdempotencyKey).not.toHaveBeenCalled();
      expect(database.insertMessage).not.toHaveBeenCalled();

      expect((await send(exact)).status).toBe(201);
      expect(database.insertMessage).toHaveBeenCalledTimes(1);
    } finally {
      await close();
    }
  });
});
