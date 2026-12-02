/**
 * Kit handed out from stock at registration (ACA-1912, ID-5), the member-standard lane: when a
 * member registers, staff can hand them kit from a branch's shelf. The registration flow owns the
 * request and who may act on it; the stock lives in the ONE inventory ledger in commerce
 * (`shop/kit-issues.ts`), reached only through its service client, never its tables. Each line is
 * an `issued` movement recorded against the registration and, when it names one, the member
 * (athlete) the kit went to.
 *
 * - Who: staff with `registrations.review` on the request's scope (commerce also needs
 *   `orders.manage` on the node the kit comes from, as for any stock movement). A request of
 *   another academy answers not_found (RLS), never a hint.
 * - When: while the request is open or accepted (`kitHandOutAllowed`); a declined or withdrawn
 *   request is closed.
 * - Retries: the Idempotency-Key is forwarded to commerce, whose durable record replays the first
 *   answer, so a retried hand-out never takes stock twice. A shelf that cannot cover a line
 *   refuses the whole hand-out (nothing moves; stock never goes below zero).
 * - Undo: declining or withdrawing the request puts the kit back (`registrations.ts`, compensating
 *   movements, never a delete) through people's put-back outbox (`registration-kit-outbox.ts`), so
 *   the decision never waits on commerce. A hand-out that finds its request closed once its kit
 *   was taken stages its own put-back in the same outbox and says so; commerce's lock per
 *   registration keeps the hand-out and any reversal from interleaving.
 * - The early path (CTO ruling, 30 Nov): before commerce is asked, one transaction marks the
 *   registration's kit as attempted (only while the request is still open) and arms a guard row in
 *   the outbox (`armKitHandOut`); once commerce answered, or failed, `settleKitHandOut` stages the
 *   hand-out's own put-back if the request closed meanwhile and removes the guard. A hand-out that
 *   dies between commerce's commit and that settle leaves the guard, which the relay runs after
 *   its hold: no kit is left out on a closed request without a row.
 * - Commerce refuses the hand-out with `money_module_off` where the Shop (`payments`) is off; the
 *   put-back is never gated, so kit always goes back on the shelf.
 *
 * No personal data leaves people: commerce gets ids, sizes and counts only.
 */
import { fromPublicId, withTenant } from "@academorix/db";
import { api, type Header } from "encore.dev/api";
import { commerce } from "~encore/clients";

import { can, tenantCaller } from "../../../../../../platform/service-kit/authz";
import { coded, guard } from "../../../../../../platform/service-kit/errors";
import { idempotencyActor, idempotent } from "../../../../../../platform/service-kit/idempotency";
import type { Caller } from "../../athletes/services/access.service";
import { idempotencyStore } from "../../../infra/cache";
import type { RegistrationEntity } from "../../../database/entities/entities";
import { gate } from "../../people/functions/gate.function";
import { getOrm } from "../../../database/orm";
import type {
  RegistrationKitItemWire,
  RegistrationKitLineWire,
} from "../../people/functions/wire.function";
import { armKitHandOut, settleKitHandOut } from "./registration-kit-outbox";
import { kitHandOutAllowed } from "./registration-kit-rules";
import { registrationOr404 } from "./registrations.action";

/** The request, read in the caller's academy; not_found for another academy's or an unknown id. */
async function reviewable(a: Caller, id: string): Promise<RegistrationEntity> {
  const orm = await getOrm();
  const reg = await withTenant(orm, a, (em) => registrationOr404(em, id));
  if (!can(a, "registrations.review", reg.scopePath))
    throw coded.permissionDenied(
      "people_your_role_cannot_review_registrations",
      "your role can't review registrations",
    );
  return reg;
}

const closed = (message: string) =>
  coded.failedPrecondition("people_registration_kit_closed", message);

interface HandOutRegistrationKitRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  id: string;
  /** The node (branch) whose shelf the kit comes from. */
  scopeId: string;
  items: RegistrationKitItemWire[];
  /** A short note kept on the stock movements (never in the audit). */
  note?: string | null;
}

/**
 * `POST /people/registrations/:id/kit`: hand kit out from stock for a registration. Answers every
 * line the registration was handed so far.
 */
export const handOutRegistrationKit = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/people/registrations/:id/kit",
  },
  async (req: HandOutRegistrationKitRequest): Promise<{ kit: RegistrationKitLineWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("enrollment", a.tenantID);
      fromPublicId("registration", req.id);
      fromPublicId("scope", req.scopeId);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "handOutRegistrationKit",
          key: req.idempotencyKey,
        },
        async () => {
          const reg = await reviewable(a, req.id);
          if (!kitHandOutAllowed(reg.status))
            throw closed("This request is closed, so no kit can be handed out for it");
          const athleteId: string | null = reg.result?.athleteId ?? reg.athleteId ?? null;
          // The early path: mark the kit attempted and arm the guard BEFORE commerce takes stock,
          // only while the request is still open (a decision committed first closes it here).
          const orm = await getOrm();
          const armed = await withTenant(orm, a, (em) =>
            armKitHandOut(em, a, reg.id, req.idempotencyKey),
          );
          if (!armed) throw closed("This request is closed, so no kit can be handed out for it");
          let kit: RegistrationKitLineWire[] = [];
          // A decline or withdrawal may have committed while the kit was being handed out: then
          // the settle stages this hand-out's own put-back in the outbox (the decision's reversal
          // may have run before this kit existed). The relay puts it back; a retried hand-out
          // stages nothing twice (same key). If the settle fails, the guard stays for the relay.
          const settle = () =>
            withTenant(orm, a, (em) =>
              settleKitHandOut(em, a, reg.id, req.idempotencyKey, kit.length),
            );
          try {
            ({ kit } = await commerce.issueRegistrationKit({
              idempotencyKey: req.idempotencyKey,
              registrationId: reg.id,
              athleteId,
              scopeId: req.scopeId,
              items: req.items.map((i) => ({
                productId: i.productId,
                variant: i.variant ?? null,
                quantity: i.quantity,
              })),
              note: req.note ?? null,
            }));
          } catch (e) {
            // Commerce refused or failed (it may still have committed): settle all the same.
            await settle();
            throw e;
          }
          const open = await settle();
          if (!open)
            throw closed(
              "This request was closed while the kit was being handed out, so the kit goes back on the shelf",
            );
          return { kit };
        },
      );
    }),
);

/**
 * `GET /people/registrations/:id/kit`: every line of kit the registration was handed, each with
 * its reversal once the request was declined or withdrawn. Staff with `registrations.review`.
 */
export const getRegistrationKit = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/people/registrations/:id/kit",
  },
  async (req: { id: string }): Promise<{ kit: RegistrationKitLineWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("enrollment", a.tenantID);
      fromPublicId("registration", req.id);
      const reg = await reviewable(a, req.id);
      return commerce.registrationKit({ registrationId: reg.id });
    }),
);
