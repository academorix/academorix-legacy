import {
  fromFor,
  replyToFor,
  type EmailInput,
  type EmailProvider,
  type SendOutcome,
} from "./email.function";

/** The Resend adapter: the HTTP call `sendEmail` has always made, moved here unchanged. */
export const resendEmail: EmailProvider<{ apiKey: string }> = {
  id: "resend",
  async send(input: EmailInput, { apiKey: key }): Promise<SendOutcome> {
    try {
      const r = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          authorization: `Bearer ${key}`,
          "content-type": "application/json",
          "idempotency-key": input.idempotencyKey,
        },
        body: JSON.stringify({
          from: fromFor(input),
          to: [input.to],
          subject: input.subject,
          html: input.html,
          text: input.text,
          ...(replyToFor(input) ? { reply_to: replyToFor(input) } : {}),
          ...(input.bcc?.length ? { bcc: input.bcc } : {}),
          ...(input.headers ? { headers: input.headers } : {}),
          ...(input.attachments?.length ? { attachments: input.attachments } : {}),
          ...(input.tags
            ? {
                tags: Object.entries(input.tags).map(([name, value]) => ({
                  name,
                  value: value.replace(/[^A-Za-z0-9_-]/g, "_"),
                })),
              }
            : {}),
        }),
      });
      const body = (await r.json().catch(() => ({}))) as { id?: string; name?: string };
      if (r.ok && body.id) return { status: "sent", providerRef: body.id };
      const code = body.name ?? `http_${r.status}`;
      // 422 validation (bad address) will never succeed: bounce instead of retrying.
      return { status: r.status === 422 ? "bounced" : "failed", error: `resend:${code}` };
    } catch {
      return { status: "failed", error: "resend:network" };
    }
  },
};
