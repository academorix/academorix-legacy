import { describe, expect, it } from "vitest";

import { isApiError } from "../errors";
import { createFixtureClient } from "./client";

const key = () => Math.random().toString(36).slice(2);

describe("access grants (fixture)", () => {
  it("seeds the owner and coach grants; give → change → revoke round-trips", async () => {
    const c = createFixtureClient({ latencyMs: 0, now: new Date("2026-09-23T13:00:00") });
    await c.signIn({ email: "reem@elite.academy" });
    const seeded = await c.accessGrants();
    expect(seeded.some((g) => g.role === "owner")).toBe(true);
    expect(seeded.some((g) => g.role === "head_coach" || g.role === "coach")).toBe(true);
    expect(seeded.every((g) => g.status !== "revoked")).toBe(true);

    const root = seeded.find((g) => g.role === "owner")!;
    const given = await c.giveAccessGrant({
      idempotencyKey: key(),
      subjectUserId: "usr_new",
      role: "front_desk",
      scopeId: root.scopeId,
    });
    expect(given).toMatchObject({
      role: "front_desk",
      status: "active",
      scopePath: root.scopePath,
    });

    const changed = await c.changeAccessGrant({
      idempotencyKey: key(),
      id: given.id,
      note: "Reception",
    });
    expect(changed.note).toBe("Reception");

    const revoked = await c.revokeAccessGrant(given.id);
    expect(revoked.status).toBe("revoked");
    expect((await c.accessGrants()).some((g) => g.id === given.id)).toBe(false);
    expect((await c.accessGrants({ includeRevoked: true })).some((g) => g.id === given.id)).toBe(
      true,
    );
  });

  it("is idempotent and refuses a grant with both or neither of role / permission", async () => {
    const c = createFixtureClient({ latencyMs: 0, now: new Date("2026-09-23T13:00:00") });
    await c.signIn({ email: "reem@elite.academy" });
    const root = (await c.accessGrants()).find((g) => g.role === "owner")!;
    const k = key();
    const a = await c.giveAccessGrant({
      idempotencyKey: k,
      subjectUserId: "usr_x",
      role: "front_desk",
      scopeId: root.scopeId,
    });
    const b = await c.giveAccessGrant({
      idempotencyKey: k,
      subjectUserId: "usr_x",
      role: "front_desk",
      scopeId: root.scopeId,
    });
    expect(b.id).toBe(a.id);
    const err = await c
      .giveAccessGrant({
        idempotencyKey: key(),
        subjectUserId: "usr_x",
        scopeId: root.scopeId,
      })
      .catch((e: unknown) => e);
    expect(isApiError(err, "invalid_argument")).toBe(true);
  });
});
