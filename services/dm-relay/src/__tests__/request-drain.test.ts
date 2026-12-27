import { EventEmitter } from "events";
import type { IncomingMessage, ServerResponse } from "http";
import { InflightCounter } from "../inflight-counter";

it("settles each request once and releases all waiters when the last client disconnects", async () => {
  const counter = new InflightCounter();
  function request() {
    const req = new EventEmitter() as IncomingMessage;
    const res = new EventEmitter() as ServerResponse;
    counter.trackRequest(req, res);
    return { req, res };
  }

  const first = request();
  const last = request();
  const drained = jest.fn();
  const waiters = [counter.drain().then(drained), counter.drain().then(drained)];

  first.res.emit("finish");
  first.res.emit("close");
  await Promise.resolve();
  expect(counter.value).toBe(1);
  expect(drained).not.toHaveBeenCalled();

  last.req.emit("aborted");
  expect(counter.value).toBe(0);
  last.res.emit("close");
  last.res.emit("finish");
  await Promise.all(waiters);
  expect(counter.value).toBe(0);
  expect(drained).toHaveBeenCalledTimes(2);

  const disconnected = request();
  disconnected.res.emit("close");
  expect(counter.value).toBe(0);
});
