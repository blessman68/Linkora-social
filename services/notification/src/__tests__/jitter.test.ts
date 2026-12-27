import { NotificationQueue } from "../queue";

it("samples the full retry window and dead-letters after the last attempt", async () => {
  jest.useFakeTimers({ now: 0 });
  const log = jest.spyOn(console, "error").mockImplementation(() => undefined);
  try {
    const times: number[] = [];
    const random = jest.fn().mockReturnValueOnce(0).mockReturnValueOnce(0.99999)
      .mockReturnValueOnce(0.5).mockReturnValueOnce(0.99999);
    const queue = new NotificationQueue<string>(async () => {
      times.push(Date.now());
      throw new Error("offline");
    }, { random, baseDelayMs: 100, maxDelayMs: 250, maxRetries: 4 });
    const id = queue.enqueue("job");
    const drained = queue.stopAndDrain();
    await jest.runAllTimersAsync();
    await drained;
    expect(times).toEqual([0, 0, 200, 325, 575]);
    expect(random).toHaveBeenCalledTimes(4);
    expect(queue.getDeadLetters()).toMatchObject([{ id, attempts: 5, error: "offline" }]);
    expect(queue.depth).toBe(0);
  } finally {
    log.mockRestore();
    jest.useRealTimers();
  }
});
