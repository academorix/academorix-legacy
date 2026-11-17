import { describe, expect, it, vi } from "vitest";

import type { RouteContext } from "./routes";
import { STAFF_CUSTOM_ROUTES } from "./routes-staff-custom";

/*
 * Staff photo links (GET /tenancy/staff/photos/links): the route sends the user ids 100 per
 * request (a short query string) and joins the answers; an empty list sends nothing.
 */

function ctx() {
  const tenancy = {
    staffPhotoLinks: vi.fn(async (req: { userIds: string[]; size?: string }) => ({
      links: req.userIds.map((userId) => ({
        userId,
        staffId: `stf_${userId}`,
        url: `https://signed.test/${userId}`,
        expiresAt: "2026-11-14T00:05:00Z",
      })),
    })),
  };
  const c = {
    enc: { tenancy },
    now: () => 0,
    tenancyChanged: () => undefined,
  } as unknown as RouteContext;
  return { c, tenancy };
}

const links = (c: RouteContext, userIds: string[], size?: "256" | "1024") =>
  STAFF_CUSTOM_ROUTES.staffPhotoLinks!.impl(c)({
    userIds: userIds as never,
    ...(size ? { size } : {}),
  }) as Promise<{ links: readonly { userId: string }[] }>;

describe("staffPhotoLinks route", () => {
  it("splits 200 ids into two requests of 100 and joins every answer, in order", async () => {
    const { c, tenancy } = ctx();
    const ids = Array.from({ length: 200 }, (_, i) => `usr_${i}`);
    const out = await links(c, ids, "1024");
    expect(tenancy.staffPhotoLinks).toHaveBeenCalledTimes(2);
    for (const [req] of tenancy.staffPhotoLinks.mock.calls) {
      expect(req.userIds).toHaveLength(100);
      expect(req.size).toBe("1024");
    }
    expect(out.links.map((l) => l.userId)).toEqual(ids);
  });

  it("101 ids are two requests (100 and 1); 100 or fewer are one; none sends nothing", async () => {
    const odd = ctx();
    await links(
      odd.c,
      Array.from({ length: 101 }, (_, i) => `usr_${i}`),
    );
    expect(odd.tenancy.staffPhotoLinks.mock.calls.map(([r]) => r.userIds.length)).toEqual([100, 1]);
    expect(odd.tenancy.staffPhotoLinks.mock.calls[0]![0]).not.toHaveProperty("size");

    const one = ctx();
    await links(
      one.c,
      Array.from({ length: 100 }, (_, i) => `usr_${i}`),
    );
    expect(one.tenancy.staffPhotoLinks).toHaveBeenCalledTimes(1);

    const none = ctx();
    expect(await links(none.c, [])).toEqual({ links: [] });
    expect(none.tenancy.staffPhotoLinks).not.toHaveBeenCalled();
  });
});
