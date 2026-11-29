import type { HttpRoutes } from "./routes";

/*
 * The inspection handshake's academy side (services/oversight/handshake) — spread into `HTTP_ROUTES`.
 * The server takes no Idempotency-Key here: it answers a repeat confirmation by the same person with the
 * first one and spends no second proof, so the key the shared write path adds is not sent. The wire's
 * closed word lists are the contract's, so the answer is the contract's shape as it stands.
 */

export const INSPECTION_HANDSHAKE_ROUTES: HttpRoutes = {
  confirmInspectionHandshake: {
    service: "handshake",
    endpoint: "POST /inspections/handshake/confirm",
    impl: (c) => (i) =>
      c.enc.handshake.confirmInspectionHandshake({
        code: i.code,
        representative: {
          role: i.representative.role,
          displayName: i.representative.displayName,
        },
        presenceProofId: i.presenceProofId,
      }),
  },
};
