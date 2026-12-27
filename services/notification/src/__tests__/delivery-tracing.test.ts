import { context, trace } from "@opentelemetry/api";
import { node, tracing } from "@opentelemetry/sdk-node";
import { dispatch } from "../dispatcher";
import { NotificationQueue } from "../queue";

jest.mock("../preferences", () => ({
  getUserPreferences: async (userAddress: string) => ({
    userAddress,
    channels: { push: userAddress === "a", email: userAddress === "b", inApp: false },
  }),
}));

function gate() {
  let release!: () => void;
  const ready = new Promise<void>((resolve) => { release = resolve; });
  return { ready, release };
}

it("links interleaved attempts to ended requests without exporting content", async () => {
  const exporter = new tracing.InMemorySpanExporter();
  const provider = new node.NodeTracerProvider({
    spanProcessors: [new tracing.SimpleSpanProcessor(exporter)],
  });
  provider.register();
  try {
    const tracer = provider.getTracer("fixture");
    const start = gate();
    const finishA = gate();
    const queue = new NotificationQueue<string>(async (recipient) => {
      if (recipient === "blocker") return start.ready;
      await dispatch({ recipient, title: "private-title", body: "private-body" }, {
        send: async () => {
          if (recipient === "a") await finishA.ready;
        },
      });
      if (recipient === "b") finishA.release();
    }, { concurrency: 2, maxRetries: 0 });

    // Occupy both workers so the requests end before either job is picked up.
    queue.enqueue("blocker");
    queue.enqueue("blocker");
    const origins = ["a", "b"].map((recipient) =>
      tracer.startActiveSpan("request", (span) => {
        queue.enqueue(recipient);
        span.end();
        return span.spanContext();
      })
    );
    start.release();
    await queue.stopAndDrain();
    await provider.forceFlush();
    const attempts = exporter.getFinishedSpans().filter((s) => s.name === "notification.delivery.attempt");
    expect(attempts).toHaveLength(2);
    for (const [index, channel] of ["push", "email"].entries()) {
      const span = attempts.find((s) => s.attributes["notification.channel"] === channel);
      expect(span?.spanContext().traceId).toBe(origins[index]?.traceId);
      expect(span?.links.map((link) => link.context.spanId)).toEqual([origins[index]?.spanId]);
      expect(span?.attributes["notification.outcome"]).toBe("success");
      expect(JSON.stringify([span?.attributes, span?.events, span?.links, span?.status]))
        .not.toContain("private-");
    }
  } finally {
    trace.disable();
    context.disable();
    await provider.shutdown();
  }
});
