import { describe, expect, it, vi } from "vitest";

import type { RouteContext } from "../routes";
import { WALLET_ROUTES } from "../routes-wallet";

const PASS = {
  id: "wps_1",
  kind: "membership",
  subjectId: "ath_1",
  status: "active",
  createdAt: "2026-10-18T00:00:00Z",
  revokedAt: null,
};

function ctx() {
  const listPasses = vi.fn(async () => ({ items: [PASS] }));
  const issuePass = vi.fn(async () => ({
    pass: PASS,
    token: "awp1.x",
    applePkpassBase64: null,
    googleSaveUrl: "https://pay.google.com/gp/v/save/jwt",
  }));
  const revokePass = vi.fn(async () => ({ ...PASS, status: "revoked" }));
  const c = {
    enc: { wallet: { listPasses, issuePass, revokePass } },
    now: () => 0,
    tenancyChanged: () => undefined,
  } as unknown as RouteContext;
  return { c, listPasses, issuePass, revokePass };
}

describe("wallet routes (row 2.21)", () => {
  it("list: GET /wallet/passes", async () => {
    const { c, listPasses } = ctx();
    const r = await WALLET_ROUTES.walletPasses!.impl(c)();
    expect(listPasses).toHaveBeenCalledOnce();
    expect(r.items[0]?.id).toBe("wps_1");
  });

  it("issue: forwards the idempotency key, athlete and locale only", async () => {
    const { c, issuePass } = ctx();
    const r = await WALLET_ROUTES.issueWalletPass!.impl(c)({
      idempotencyKey: "k1",
      athleteId: "ath_1",
      locale: "ar",
    });
    expect(issuePass).toHaveBeenCalledWith({
      idempotencyKey: "k1",
      athleteId: "ath_1",
      locale: "ar",
    });
    expect(r.token).toBe("awp1.x");
    expect(r.applePkpassBase64).toBeNull();
  });

  it("revoke: id in the path, key in the header", async () => {
    const { c, revokePass } = ctx();
    const r = await WALLET_ROUTES.revokeWalletPass!.impl(c)({ idempotencyKey: "k2", id: "wps_1" });
    expect(revokePass).toHaveBeenCalledWith("wps_1", { idempotencyKey: "k2" });
    expect(r.status).toBe("revoked");
  });
});
