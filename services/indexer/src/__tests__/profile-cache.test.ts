import { profileCacheKey, RedisQueryCache } from "../cache";

it("shares pending reads per address and releases both successful and failed reads", async () => {
  const cache = new RedisQueryCache();
  let resolveA!: (value: string) => void;
  let rejectB!: (error: Error) => void;
  const a = new Promise<string>((resolve) => (resolveA = resolve));
  const b = new Promise<string>((_, reject) => (rejectB = reject));
  const lookup = jest.fn((address: string) => (address === "A" ? a : b));
  const read = (address: string) =>
    cache.getOrLoad(profileCacheKey(address), 60, () => lookup(address));

  const reads = Promise.allSettled([read("A"), read("B"), read("A"), read("B")]);
  await Promise.resolve();
  expect(lookup.mock.calls).toEqual([["A"], ["B"]]);
  const error = new Error("query failed");
  resolveA("Alice");
  rejectB(error);
  const success = { status: "fulfilled", value: "Alice" };
  const failure = { status: "rejected", reason: error };
  expect(await reads).toEqual([success, failure, success, failure]);

  lookup.mockImplementation(async (address) => address);
  await expect(Promise.all([read("A"), read("B")])).resolves.toEqual(["A", "B"]);
  expect(lookup).toHaveBeenCalledTimes(4);
});
