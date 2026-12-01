import type { IssuedWalletPass, WalletPass } from "../platform/wallet-passes";
import type { HttpRoutes } from "./routes";

/* Wallet passes (services/academorix/money/wallet, row 2.21) — spread into `HTTP_ROUTES`. */

export const WALLET_ROUTES: HttpRoutes = {
  walletPasses: {
    service: "wallet",
    endpoint: "GET /wallet/passes",
    impl: (c) => async () => (await c.enc.wallet.listPasses()) as { items: WalletPass[] },
  },
  issueWalletPass: {
    service: "wallet",
    endpoint: "POST /wallet/passes",
    impl: (c) => async (i) =>
      (await c.enc.wallet.issuePass({
        idempotencyKey: i.idempotencyKey,
        athleteId: i.athleteId,
        locale: i.locale,
      })) as IssuedWalletPass,
  },
  revokeWalletPass: {
    service: "wallet",
    endpoint: "PUT /wallet/passes/:id/revoke",
    impl: (c) => async (i) =>
      (await c.enc.wallet.revokePass(i.id, { idempotencyKey: i.idempotencyKey })) as WalletPass,
  },
};
