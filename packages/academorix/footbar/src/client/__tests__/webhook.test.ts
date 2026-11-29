import { describe, expect, it } from "vitest";

import { WEBHOOK_DEAUTHORIZED, WEBHOOK_SESSION_CREATE } from "../../__recorded__/recorded";
import { parseWebhook, webhookIdempotencyKey } from "../webhook";

describe("webhook parser", () => {
  it("parses a session create as a hint with an idempotency key", () => {
    const r = parseWebhook(JSON.stringify(WEBHOOK_SESSION_CREATE));
    expect(r).toEqual({
      ok: true,
      event: {
        kind: "session",
        aspect: "create",
        sessionId: 90377,
        userId: 4812,
        eventTime: "2026-09-21T11:40:03Z",
        idempotencyKey: "footbar:90377:create:2026-09-21T11:40:03Z",
      },
    });
  });

  it('recognises deauthorisation (authorized: "false" string or boolean)', () => {
    expect(parseWebhook(WEBHOOK_DEAUTHORIZED)).toMatchObject({
      ok: true,
      event: { kind: "deauthorized", userId: 4812 },
    });
    expect(parseWebhook({ ...WEBHOOK_DEAUTHORIZED, updates: { authorized: false } })).toMatchObject(
      { ok: true, event: { kind: "deauthorized" } },
    );
    expect(parseWebhook({ ...WEBHOOK_DEAUTHORIZED, updates: { nickname: "x" } })).toMatchObject({
      ok: true,
      event: { kind: "user_update" },
    });
  });

  it("the same delivery retried yields the same key; a later update a different one", () => {
    const a = parseWebhook(WEBHOOK_SESSION_CREATE);
    const b = parseWebhook({ ...WEBHOOK_SESSION_CREATE });
    const c = parseWebhook({ ...WEBHOOK_SESSION_CREATE, aspect_type: "update" });
    expect(a.ok && b.ok && a.event.idempotencyKey === b.event.idempotencyKey).toBe(true);
    expect(c.ok && c.event.idempotencyKey).toBe(
      webhookIdempotencyKey(90377, "update", "2026-09-21T11:40:03Z"),
    );
  });

  it("never throws on junk", () => {
    expect(parseWebhook("{not json")).toEqual({ ok: false, reason: "Body is not JSON" });
    expect(parseWebhook({ object_type: "team" }).ok).toBe(false);
    expect(parseWebhook(null).ok).toBe(false);
  });
});
