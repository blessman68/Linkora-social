import { mergeMessages, type DecryptedMessage } from "../messages";

const pending: DecryptedMessage = {
  id: "local",
  sender: "A",
  recipient: "B",
  message_index: 1,
  timestamp: 1,
  created_at: "",
  content: "hello",
  ciphertext_b64: "abc",
  decryptionFailed: false,
  status: "pending",
};

it("reconciles a retry once and ignores delayed failures", () => {
  const failed = { ...pending, status: "failed" as const };
  const ack = { ...pending, id: "server", timestamp: 2, status: undefined };
  const later = { ...ack, id: "later", timestamp: 3, message_index: 2 };
  const retrying = mergeMessages([failed, later], [pending]);
  expect(retrying).toEqual([pending, later]);
  expect(mergeMessages(retrying, [ack, ack, failed])).toEqual([ack, later]);
});

it("keeps identical content from separate sends and opposite directions", () => {
  const reply = { ...pending, sender: "B", recipient: "A" };
  expect(mergeMessages([pending], [reply, { ...pending, message_index: 2 }])).toHaveLength(3);
});
