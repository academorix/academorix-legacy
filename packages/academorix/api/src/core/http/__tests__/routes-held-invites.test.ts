import { describe, expect, it, vi } from "vitest";

import { HTTP_ROUTES } from "../routes";

/*
 * Held family invites: one client method per endpoint. `POST /people/invites/send-held` is
 * `sendHeldFamilyInvites` (the import flow and the dashboard card share it); the count stays
 * `heldInviteCount`. A second method on the same endpoint would split the hooks and their caches.
 */

const methodsFor = (endpoint: string) =>
  Object.entries(HTTP_ROUTES)
    .filter(([, route]) => route?.endpoint === endpoint)
    .map(([method]) => method);

describe("held invite routes", () => {
  it("send-held is served by sendHeldFamilyInvites only", () => {
    expect(methodsFor("POST /people/invites/send-held")).toEqual(["sendHeldFamilyInvites"]);
    expect(Object.keys(HTTP_ROUTES)).not.toContain("sendHeldInvites");
  });

  it("the held count stays mapped to its own endpoint", () => {
    expect(methodsFor("GET /people/invites/held-count")).toEqual(["heldInviteCount"]);
  });

  it("sendHeldFamilyInvites passes the key and the children it is narrowed to", async () => {
    const send = vi.fn(async () => ({ sent: 2, remaining: 0 }));
    const route = HTTP_ROUTES.sendHeldFamilyInvites!;
    const impl = (route.impl as (c: unknown) => (i: unknown) => Promise<unknown>)({
      enc: { people: { sendHeldFamilyInvites: send } },
    });
    expect(await impl({ idempotencyKey: "k1" })).toEqual({ sent: 2, remaining: 0 });
    await impl({ idempotencyKey: "k2", athleteIds: ["ath_1"] });
    expect(send.mock.calls).toEqual([
      [{ idempotencyKey: "k1" }],
      [{ idempotencyKey: "k2", athleteIds: ["ath_1"] }],
    ]);
  });
});
