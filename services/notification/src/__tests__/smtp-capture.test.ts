import { sendEmail } from "../channels/email";

const capture = process.env.SMTP_CAPTURE === "1" ? describe : describe.skip;

capture("local SMTP delivery", () => {
  const payload = {
    recipient: "reader@example.test",
    subject: "Linkora capture",
    template: "notification",
    data: { title: "Capture", message: "Synthetic delivery" },
  };
  const deliver = (port: number) =>
    sendEmail(payload, {
      fromAddress: "sender@example.test",
      unsubscribeBaseUrl: "https://example.test/unsubscribe",
      smtp: { host: "127.0.0.1", port, timeoutMs: 1500 },
    });

  it("captures the SMTP envelope, recipient header and subject", async () => {
    await deliver(1025);
    const response = await fetch("http://127.0.0.1:8025/api/v2/messages", {
      signal: AbortSignal.timeout(2000),
    });
    expect(response.ok).toBe(true);
    const { items } = await response.json();
    expect(items).toHaveLength(1);
    expect(items[0].Raw.To).toEqual([payload.recipient]);
    expect(items[0].Content.Headers.To).toEqual([payload.recipient]);
    expect(items[0].Content.Headers.Subject).toEqual([payload.subject]);
    expect(items[0].Content.Body).toContain("Synthetic delivery");
  }, 6000);

  it("rejects delivery to an unavailable local sink within three seconds", async () => {
    await expect(deliver(1)).rejects.toMatchObject({ code: expect.stringMatching(/^(ESOCKET|ECONNREFUSED)$/) });
  }, 3000);
});
