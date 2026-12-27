import type { RelayMessage } from "./relay";

export interface DecryptedMessage extends RelayMessage {
  content: string;
  decryptionFailed: boolean;
  status?: "pending" | "failed";
}

export function sendKey(message: RelayMessage) {
  return [message.sender, message.recipient, message.message_index].join(":");
}

export function mergeMessages(current: DecryptedMessage[], updates: DecryptedMessage[]) {
  const bySend = new Map(current.map((message) => [sendKey(message), message]));
  for (const message of updates) {
    const key = sendKey(message);
    const previous = bySend.get(key);
    // A late transport error cannot undo an acknowledgement from history.
    if (previous && !previous.status && message.status) continue;
    bySend.set(key, message);
  }
  return [...bySend.values()].sort((a, b) => a.timestamp - b.timestamp);
}

// The relay accepts signed 32-bit indices. Reserve opposite parities for
// each direction and persist the high-water mark before encrypting.
export async function reserveIndex(sender: string, recipient: string, history: DecryptedMessage[]) {
  const key = "linkora:dm:index:" + sender + ":" + recipient;
  const allocate = () => {
    const previous = history.reduce(
      (highest, message) => Math.max(highest, message.message_index),
      Number(localStorage.getItem(key) ?? -1)
    );
    const seconds = Math.floor(Date.now() / 1000) - 1704067200; // since 2024-01-01
    const counter = Math.max(seconds, Math.floor(previous / 2) + 1);
    const index = counter * 2 + (sender < recipient ? 0 : 1);
    if (!Number.isInteger(index) || index < 0 || index > 2147483647) {
      throw new Error("Unable to reserve a message index");
    }
    localStorage.setItem(key, String(index));
    return index;
  };
  return navigator.locks ? navigator.locks.request(key, allocate) : allocate();
}
