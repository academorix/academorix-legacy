import { ADD_ONS, ADD_ON_IDS, type AddOnId } from "@academorix/domain";
import { api, type Header } from "encore.dev/api";
import { info } from "encore.dev/log";
import { tenancy } from "~encore/clients";

import type { AuthData } from "../../../../../service-kit/auth-data";
import { envConfig } from "../../../../../service-kit/env-config";
import { coded, guard } from "../../../../../service-kit/errors";
import { idempotent, idempotencyActor } from "../../../../../service-kit/idempotency";
import { recordAudit } from "../functions/audit-publish.function";
import { operatorWith } from "../../operator_roster/services/authority.service";
import { idempotencyStore } from "../../../infra/cache";
import { academyOf, operatorFor } from "./operator-console.action";
import {
  END_REFUSAL_MESSAGE,
  GRANT_REFUSAL_MESSAGE,
  endAtOf,
  endRefusal,
  grantRefusal,
  isAddOnId,
  isOpsGrantSource,
  onPlanOf,
  type AddOnState,
  type OpsGrantSource,
} from "./ops-add-ons-rule";
import { operatorReason } from "../../support_chat/services/settings-read.service";
import { logOperatorAction } from "../../operator_roster/services/trail.service";
import type { OperatorAddOnWire, OperatorTenantAddOnsWire } from "../functions/wire.function";

/*
 * The Ops half of the own domain's sell path (ACA-2501, after ACA-750): an academy's add-ons on
 * its Ops page, and an operator's grant or end of one, through tenancy's internal entitlement
 * store (`/internal/tenancy/add-ons/start` and `/end`). The academy buys it itself on Plan and
 * billing (tenancy add-on-purchase.ts); Ops gives it as goodwill (source `operator`) or records
 * one agreed in a signed order form (source `contract`). What Ops may grant or end is the pure
 * rule in ops-add-ons-rule.ts.
 *
 *   GET  /support/operator/tenants/:id/add-ons                every catalogue add-on: running or
 *                                                            not, since, source, ends, how the plan
 *                                                            has it, and whether Ops may grant /
 *                                                            end it (Operator Flag + second factor)
 *   POST /support/operator/tenants/:id/add-ons/:addOn/grant   roster `billing`, a fresh second
 *                                                            factor, a reason, an Idempotency-Key
 *   POST /support/operator/tenants/:id/add-ons/:addOn/end     the same; now, or on a date up to a
 *                                                            year ahead; only a grant Ops made
 *
 * A grant gives away a priced add-on, so it is a billing write like a credit or a coupon. The
 * request is in the operator trail BEFORE tenancy commits (a retry after a failed audit never
 * leaves a grant with no record of who asked), then the academy's audit log gets the operator's
 * line with the reason (`add_on.granted` / `add_on.grant_ended`), next to tenancy's own system
 * line (`add_on.started` / `add_on.ended`). Ids, a source word and times only; no price is sent
 * or computed here.
 */

type Idem = { idempotencyKey: Header<"Idempotency-Key"> };

const nameOf = (id: AddOnId) => ADD_ONS[id].name;

/** One add-on's line on the Ops page, from tenancy's answer and the academy's plan. */
function lineOf(
  id: AddOnId,
  plan: string | null,
  state: (AddOnState & { since: string | null; endedAt: string | null }) | null,
): OperatorAddOnWire {
  const source = state?.active && isSource(state.source) ? state.source : null;
  return {
    id,
    name: nameOf(id),
    active: state?.active ?? false,
    since: state?.active ? state.since : null,
    source,
    endedAt: state?.active ? null : (state?.endedAt ?? null),
    endsAt: state?.active ? state.endsAt : null,
    onPlan: onPlanOf(id, plan),
    grantable: grantRefusal(id, plan, state, envConfig()) === null,
    endable: endRefusal(state) === null,
  };
}

const SOURCES = ["purchase", "operator", "contract", "trial"] as const;
type Source = (typeof SOURCES)[number];
const isSource = (v: unknown): v is Source => SOURCES.some((s) => s === v);

/** The academy's add-ons as tenancy answers them, by id. */
async function statesOf(tenantId: string) {
  const { addOns } = await tenancy.academyAddOnsInternal({ tenantId });
  return new Map(addOns.map((x) => [x.id, x]));
}

async function pageOf(t: { id: string; plan: string | null }): Promise<OperatorTenantAddOnsWire> {
  const states = await statesOf(t.id);
  return {
    tenantId: t.id,
    plan: t.plan,
    addOns: ADD_ON_IDS.map((id) => lineOf(id, t.plan, states.get(id) ?? null)),
  };
}

function addOnOf(raw: string): AddOnId {
  if (!isAddOnId(raw))
    throw coded.invalidArgument("support_unknown_add_on", "not an add-on of the catalogue");
  return raw;
}

/** The trail row and the academy's audit line for one operator add-on write. */
async function recordAddOn(
  a: AuthData,
  tenantId: string,
  action: "add_on.granted" | "add_on.grant_ended",
  addOn: AddOnId,
  reason: string,
  idempotencyKey: string,
  change: { field: string; before: string | null; after: string | null },
  extra: { field: string; after: string; class: "public" | "internal" }[],
): Promise<void> {
  // The academy's audit record first, the trail row after it (support AGENTS.md).
  await recordAudit(a, tenantId, {
    action,
    scopePath: "root",
    target: { type: "settings", id: `add_on:${addOn}`, label: addOn },
    changes: [
      { field: change.field, before: change.before, after: change.after, class: "public" },
      ...extra,
    ],
    reason,
    idempotencyKey,
  });
  await logOperatorAction(a, tenantId, action, reason, {
    key: `add_on:${addOn}:${change.field}`,
    before: change.before,
    after: change.after,
  });
  info("support: operator add-on write", { operator: a.userID, tenant: tenantId, action, addOn });
}

/** `GET /support/operator/tenants/:id/add-ons` — the academy's add-ons on its Ops page. */
export const operatorTenantAddOns = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/support/operator/tenants/:id/add-ons",
  },
  async (req: { id: string }): Promise<OperatorTenantAddOnsWire> =>
    guard(async () => {
      await operatorFor(false);
      const t = await academyOf(req.id);
      return pageOf(t);
    }),
);

/**
 * `POST /support/operator/tenants/:id/add-ons/:addOn/grant` — start an add-on for the academy as
 * an Ops grant (`operator`, the default) or a contract (`contract`). Refused while it runs, when
 * the plan includes it, or for an add-on Ops does not grant. `changed: false` when the academy's
 * own purchase or trial started it in between (that stretch keeps its source; nothing is audited).
 */
export const grantTenantAddOn = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/support/operator/tenants/:id/add-ons/:addOn/grant",
  },
  async (
    req: Idem & { id: string; addOn: string; reason: string; source?: string },
  ): Promise<{ addOn: OperatorAddOnWire; changed: boolean }> =>
    guard(async () => {
      const a = await operatorWith("billing", { stepUp: true });
      const reason = await operatorReason(req.reason);
      const addOn = addOnOf(req.addOn);
      const source: OpsGrantSource = req.source === undefined ? "operator" : sourceOf(req.source);
      const t = await academyOf(req.id);
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(a),
          op: `grantAddOn:${a.userID}:${t.id}:${addOn}`,
          key: req.idempotencyKey,
        },
        async () => {
          const before = (await statesOf(t.id)).get(addOn) ?? null;
          // Before the trail and before tenancy: the one start rule for this environment (ACA-2971).
          const refusal = grantRefusal(addOn, t.plan, before, envConfig());
          if (refusal)
            throw coded.failedPrecondition(
              refusal === "not_available"
                ? "support_add_on_not_available"
                : "support_add_on_not_grantable",
              GRANT_REFUSAL_MESSAGE[refusal],
            );
          await logOperatorAction(
            a,
            t.id,
            "add_on.grant_requested",
            `Grant ${addOn} (${source}): ${reason}`,
          );
          const r = await tenancy.startAddOn({ tenantId: t.id, addOn, source, by: a.userID });
          const changed = r.addOn.active && r.addOn.source === source;
          if (changed)
            await recordAddOn(
              a,
              t.id,
              "add_on.granted",
              addOn,
              reason,
              req.idempotencyKey,
              { field: "source", before: null, after: source },
              [{ field: "operator", after: a.userID, class: "internal" }],
            );
          return { addOn: lineOf(addOn, t.plan, r.addOn), changed };
        },
      );
    }),
);

function sourceOf(raw: string): OpsGrantSource {
  if (!isOpsGrantSource(raw))
    throw coded.invalidArgument(
      "support_add_on_source_is_operator_or_contract",
      "source is operator or contract",
    );
  return raw;
}

/**
 * `POST /support/operator/tenants/:id/add-ons/:addOn/end` — end an add-on Ops granted: now (`at`
 * null or omitted) or on a date up to a year ahead (it runs until then). Refused for a purchase or
 * a trial, and when it is not running. Tenancy re-checks the source under its row lock, so a
 * purchase that replaced the grant in between is never ended from here.
 */
export const endTenantAddOn = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/support/operator/tenants/:id/add-ons/:addOn/end",
  },
  async (
    req: Idem & { id: string; addOn: string; reason: string; at?: string | null },
  ): Promise<{ addOn: OperatorAddOnWire; ended: boolean }> =>
    guard(async () => {
      const a = await operatorWith("billing", { stepUp: true });
      const reason = await operatorReason(req.reason);
      const addOn = addOnOf(req.addOn);
      const at = endAtOf(req.at, new Date());
      if (at === "invalid")
        throw coded.invalidArgument(
          "support_add_on_end_date_invalid",
          "at is a time from now to a year ahead, or null for now",
        );
      const t = await academyOf(req.id);
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(a),
          op: `endAddOn:${a.userID}:${t.id}:${addOn}`,
          key: req.idempotencyKey,
        },
        async () => {
          const before = (await statesOf(t.id)).get(addOn) ?? null;
          const refusal = endRefusal(before);
          if (refusal)
            throw coded.failedPrecondition(
              "support_add_on_not_an_ops_grant",
              END_REFUSAL_MESSAGE[refusal],
            );
          await logOperatorAction(
            a,
            t.id,
            "add_on.end_requested",
            `End ${addOn} ${at ? `on ${at}` : "now"}: ${reason}`,
          );
          const r = await tenancy.endAddOn({
            tenantId: t.id,
            addOn,
            ...(at ? { at } : {}),
            sources: ["operator", "contract"],
          });
          const after = (await statesOf(t.id)).get(addOn) ?? null;
          if (r.ended)
            await recordAddOn(
              a,
              t.id,
              "add_on.grant_ended",
              addOn,
              reason,
              req.idempotencyKey,
              {
                field: "endsAt",
                before: before?.endsAt ?? null,
                after: after?.active ? after.endsAt : (after?.endedAt ?? null),
              },
              [],
            );
          return { addOn: lineOf(addOn, t.plan, after), ended: r.ended };
        },
      );
    }),
);
