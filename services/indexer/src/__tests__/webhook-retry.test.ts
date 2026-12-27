import { EventEmitter } from "events";
import { request } from "https";
import type { Pool } from "pg";
import { WebhookDispatcher } from "../webhooks";

jest.mock("dns/promises", () => ({
  lookup: async () => [{ address: "93.184.216.34", family: 4 }],
}));
jest.mock("https", () => ({ ...jest.requireActual("https"), request: jest.fn() }));

it("keeps delivery IDs per subscription across a timeout and counts attempts separately", async () => {
  const received: Record<string, string>[] = [];
  (request as jest.Mock).mockImplementation(({ headers }, respond) => {
    let timeout: () => void;
    const req = Object.assign(new EventEmitter(), {
      setTimeout: (_ms: number, callback: () => void) => { timeout = callback; },
      destroy: (error: Error): boolean => req.emit("error", error),
      end: () => {
        received.push(headers);
        if (received.length === 1) return timeout();
        const response = Object.assign(new EventEmitter(), { statusCode: 204, resume: jest.fn() });
        respond(response);
        response.emit("end");
      },
    });
    return req;
  });

  const delivery = {
    id: "101", webhook_id: "a", attempts: 1, url: "https://example.org/hook",
    secret: "fixture", event_type: "follow", payload: { eventId: "one" },
  };
  const batches = [[delivery], [{ ...delivery, attempts: 2 }],
    [{ ...delivery, id: "102", webhook_id: "b" }]];
  const query = jest.fn(async (sql: string) => ({
    rows: sql.includes("RETURNING d.id") ? batches.shift() : [],
  }));
  const dispatcher = new WebhookDispatcher({ query } as unknown as Pool);
  for (let i = 0; i < 3; i++) {
    dispatcher.start();
    await dispatcher.stop();
  }
  expect(query).toHaveBeenCalledWith(expect.any(String), [
    "101", "pending", "Webhook request timed out", 1000,
  ]);
  expect(received.map(h => [h["X-Linkora-Delivery"], h["X-Linkora-Attempt"]]))
    .toEqual([["101", "1"], ["101", "2"], ["102", "1"]]);
});
