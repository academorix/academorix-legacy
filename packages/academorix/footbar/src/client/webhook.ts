/**
 * Footbar webhook bodies. Deliveries are **unsigned**, so the body is a hint
 * only: the handler acks 200 within 2 s, enqueues, and a worker re-fetches the
 * session through the API with the stored token. The callback URL carries an
 * unguessable path token (itself an application secret). Deliveries retry up
 * to 3×, so processing is idempotent on `(object_id, aspect_type, event_time)`.
 */
import { webhookBodySchema } from "../epts/schemas";

export type FootbarWebhookEvent =
  | {
      kind: "session";
      aspect: "create" | "update" | "destroy";
      sessionId: number;
      userId: number;
      eventTime: string;
      idempotencyKey: string;
    }
  | {
      /** `authorized: "false"` — revoke the connection and purge its tokens. */
      kind: "deauthorized";
      userId: number;
      eventTime: string;
      idempotencyKey: string;
    }
  | {
      /** A user update we don't act on (kept so the handler can log + ack it). */
      kind: "user_update";
      userId: number;
      eventTime: string;
      idempotencyKey: string;
    };

export type WebhookParseResult =
  | { ok: true; event: FootbarWebhookEvent }
  | { ok: false; reason: string };

export const webhookIdempotencyKey = (
  objectId: number | string,
  aspect: string,
  eventTime: string,
) => `footbar:${objectId}:${aspect}:${eventTime}`;

const isFalse = (v: unknown) =>
  v === false || (typeof v === "string" && v.trim().toLowerCase() === "false");

/**
 * Parse a delivery body (string or already-parsed JSON). Never throws — a bad
 * body is still acked (200) and logged, since Footbar would only retry it.
 */
export function parseWebhook(body: unknown): WebhookParseResult {
  let value = body;
  if (typeof body === "string") {
    try {
      value = JSON.parse(body);
    } catch {
      return { ok: false, reason: "Body is not JSON" };
    }
  }
  const r = webhookBodySchema.safeParse(value);
  if (!r.success)
    return {
      ok: false,
      reason: r.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "),
    };
  const b = r.data;
  const idempotencyKey = webhookIdempotencyKey(b.object_id, b.aspect_type, b.event_time);
  if (b.object_type === "session")
    return {
      ok: true,
      event: {
        kind: "session",
        aspect: b.aspect_type,
        sessionId: b.object_id,
        userId: b.user_id,
        eventTime: b.event_time,
        idempotencyKey,
      },
    };
  if (b.updates && "authorized" in b.updates && isFalse(b.updates.authorized))
    return {
      ok: true,
      event: { kind: "deauthorized", userId: b.user_id, eventTime: b.event_time, idempotencyKey },
    };
  return {
    ok: true,
    event: { kind: "user_update", userId: b.user_id, eventTime: b.event_time, idempotencyKey },
  };
}
