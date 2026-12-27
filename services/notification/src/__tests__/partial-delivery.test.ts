import { createNotificationQueue } from "../dispatcher";
import { PermanentDeliveryError } from "../queue";

jest.mock("../preferences", () => ({
  getUserPreferences: async () => ({
    userAddress: "fixture",
    channels: { push: true, email: true, inApp: false },
  }),
}));

it.each(["temporary", "permanent", "exhausted"])("isolates %s email failures", async (mode) => {
  jest.useFakeTimers();
  try {
    let emails = 0;
    const send = jest.fn(async (channel: string) => {
      if (channel !== "email") return;
      emails++;
      if (mode === "permanent") throw new PermanentDeliveryError("invalid address");
      if (mode === "exhausted" || emails === 1) throw new Error("offline");
    });
    const queue = createNotificationQueue({ send });
    queue.enqueue({ recipient: "fixture", title: "Title", body: "Body" });
    const drained = queue.stopAndDrain();
    await jest.runAllTimersAsync();
    await drained;
    expect(send.mock.calls.filter(([channel]) => channel === "push")).toHaveLength(1);
    expect(emails).toBe(mode === "temporary" ? 2 : mode === "permanent" ? 1 : 4);
    if (mode === "temporary") {
      expect(queue.getDeadLetters()).toHaveLength(0);
    } else {
      expect(queue.getDeadLetters()).toMatchObject([{ state: [
        { channel: "push", success: true, attempts: 1 },
        { channel: "email", success: false, attempts: emails },
      ] }]);
    }
  } finally {
    jest.useRealTimers();
  }
});
