/**
 * Data lifecycle (docs/policies/tenant-erasure.md): the academy's closure state, closing and
 * cancelling it (`platform/tenancy`), the step-up that closing needs (`platform/identity`) and
 * the Operator Console's erasure view and closure actions (`platform/support`).
 */
import type { AcademorixClient } from "../client";
import type { HttpRoute } from "./routes";

const wire = async <T>(p: unknown): Promise<T> => (await p) as T;

export const LIFECYCLE_ROUTES: { [K in keyof AcademorixClient]?: HttpRoute<K> } = {
  academyClosure: {
    service: "tenancy",
    endpoint: "GET /tenancy/closure",
    impl: (c) => () => wire(c.enc.tenancy.closureState()),
  },
  closeAcademy: {
    service: "tenancy",
    endpoint: "POST /tenancy/close",
    impl: (c) => (i) =>
      wire(
        c.enc.tenancy.closeAcademy({
          idempotencyKey: i.idempotencyKey,
          academyName: i.academyName,
        }),
      ),
  },
  cancelAcademyClosure: {
    service: "tenancy",
    endpoint: "POST /tenancy/close/cancel",
    impl: (c) => (i) => wire(c.enc.tenancy.cancelClosing({ idempotencyKey: i.idempotencyKey })),
  },
  stepUp: {
    service: "identity",
    endpoint: "POST /identity/me/step-up",
    // The session credential travels as the browser's cookie / the client's bearer header.
    impl: (c) => (i) => wire(c.enc.identity.stepUp({ code: i.code })),
  },
  operatorErasures: {
    service: "support",
    endpoint: "GET /support/operator/erasures",
    impl: (c) => async () => wire((await c.enc.support.operatorErasures()).academies),
  },
  operatorCloseAcademy: {
    service: "support",
    endpoint: "POST /support/operator/tenants/:tenantId/close",
    impl: (c) => (i) =>
      wire(
        c.enc.support.operatorCloseAcademy(i.tenantId, {
          idempotencyKey: i.idempotencyKey,
          reason: i.reason,
        }),
      ),
  },
  operatorCancelAcademyClosure: {
    service: "support",
    endpoint: "POST /support/operator/tenants/:tenantId/close/cancel",
    impl: (c) => (i) =>
      wire(
        c.enc.support.operatorCancelClosure(i.tenantId, {
          idempotencyKey: i.idempotencyKey,
          reason: i.reason,
        }),
      ),
  },
};
