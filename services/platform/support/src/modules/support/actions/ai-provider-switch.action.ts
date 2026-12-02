import { api, type Header } from "encore.dev/api";
import { info } from "encore.dev/log";
import { ai, config } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import type {
  ProviderSwitchEffective,
  ProviderSwitchPlan,
  ProviderSwitchRules,
} from "../../../../../ai/src/modules/provider/actions/provider-switch-api.action";
import type {
  OpsProviderSwitch,
  SwitchChange,
} from "../../../../../ai/src/modules/provider/functions/provider-switch.function";
import { capabilitiesOf, operatorWith } from "../../operator_roster/services/authority.service";
import { idempotencyStore } from "../../../infra/cache";
import { operatorFor } from "./operator-console.action";
import { operatorReason } from "../../support_chat/services/settings-read.service";
import {
  logOperatorAction,
  logOperatorActionQuietly,
} from "../../operator_roster/services/trail.service";

/*
 * Ops > AI providers: the provider switch (ACA-1386, AI-D8), served here like the other operator
 * AI views (ai-operator.ts) because the ai service answers an operator `not_found` outside a
 * support session. The rules are ai's (`ai.aiProviderSwitchPlan`, provider-switch.ts): Amazon
 * Bedrock is off by default and can't be switched on while the AI notice does not name it; the
 * Bedrock Region must be on the ACA-1383 allow-list and offer every model tier's model in effect
 * (the tiers themselves are flags on Ops → Flags, ACA-2616); nothing here is a second spend cap.
 *
 *   GET /support/operator/ai/provider-switch   any operator (Operator Flag + second factor): the
 *                                              stored switch, its version, what runs now, the
 *                                              allow-list and whether this operator may change it
 *   PUT /support/operator/ai/provider-switch   roster `platform_config` + a fresh second factor
 *                                              (asked first, before anything is read), a reason,
 *                                              an Idempotency-Key and the version it was made from
 *
 * One change = the flag writes ai plans, in their safe order (Bedrock off first, on last), each kept
 * in config's override history, then ONE operator-trail row `ai.provider_switch.changed` whose
 * before / after carry the changed flags' ids and enums only (a provider, a Region, a capability
 * name). The switch exists; turning Bedrock on is an operator's decision, not a deploy.
 */

type Idem = { idempotencyKey: Header<"Idempotency-Key"> };

/** The screen's view of the switch. */
export interface OperatorAiProviderSwitchWire {
  /** The stored switch (the global overrides; null = no override) and its opaque version. */
  current: OpsProviderSwitch;
  version: string;
  /** The notice, the allow-list and the defaults the switch is checked against. */
  rules: ProviderSwitchRules;
  /** What runs right now, as the engine reads it. */
  effective: ProviderSwitchEffective;
  /** This operator holds `platform_config` (the server checks again on every write). */
  canEdit: boolean;
}

export interface AiProviderSwitchWrite extends Idem, OpsProviderSwitch {
  /** The `version` the change was made from; a newer stored switch answers `aborted`. */
  version: string;
  reason: string;
}

const viewOf = (plan: ProviderSwitchPlan, canEdit: boolean): OperatorAiProviderSwitchWire => ({
  current: plan.current,
  version: plan.version,
  rules: plan.rules,
  effective: plan.effective,
  canEdit,
});

/** The trail's before / after: the changed flags only, keyed by flag. */
const sideOf = (changes: readonly SwitchChange[], side: "before" | "after") =>
  Object.fromEntries(changes.map((c) => [c.field, c[side]]));

/** The trail row's body: which flags changed, then the operator's reason. */
const bodyOf = (changes: readonly SwitchChange[], reason: string) =>
  `${changes.map((c) => `${c.field} = ${c.after === null ? "default" : String(c.after)}`).join(", ")} — ${reason}`;

export const operatorAiProviderSwitch = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/support/operator/ai/provider-switch",
  },
  async (): Promise<OperatorAiProviderSwitchWire> =>
    guard(async () => {
      const a = await operatorFor(false);
      const [plan, caps] = await Promise.all([
        ai.aiProviderSwitchPlan({}),
        capabilitiesOf(a.userID),
      ]);
      return viewOf(plan, caps.includes("platform_config"));
    }),
);

export const setOperatorAiProviderSwitch = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/support/operator/ai/provider-switch",
  },
  async (req: AiProviderSwitchWrite): Promise<OperatorAiProviderSwitchWire> =>
    guard(async () => {
      const a = await operatorWith("platform_config", { stepUp: true });
      const reason = await operatorReason(req.reason);
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(a),
          op: `setOperatorAiProviderSwitch:${a.userID}`,
          key: req.idempotencyKey,
        },
        async () => {
          const plan = await ai.aiProviderSwitchPlan({
            next: {
              bedrock: req.bedrock,
              platformDefault: req.platformDefault,
              byCapability: req.byCapability,
              bedrockRegion: req.bedrockRegion,
            },
            version: req.version,
          });
          if (plan.writes.length === 0) return viewOf(plan, true);
          await applyWrites(a, plan, reason, req.idempotencyKey);
          await logOperatorAction(
            a,
            null,
            "ai.provider_switch.changed",
            bodyOf(plan.changes, reason),
            {
              key: "ai.provider.switch",
              before: sideOf(plan.changes, "before"),
              after: sideOf(plan.changes, "after"),
            },
          );
          info("support: operator changed the AI provider switch", {
            operator: a.userID,
            keys: plan.writes.map((w) => w.key).join(","),
          });
          return viewOf(await ai.aiProviderSwitchPlan({}), true);
        },
      );
    }),
);

/**
 * The flag writes in ai's order, each with its own Idempotency-Key derived from the request's (a
 * retry replays the writes already made). If one fails, the ones already made go into the trail
 * before the error is answered, so the trail never misses a flag that did change.
 */
async function applyWrites(
  a: AuthData,
  plan: ProviderSwitchPlan,
  reason: string,
  idempotencyKey: string,
): Promise<void> {
  const done: string[] = [];
  try {
    for (const [i, w] of plan.writes.entries()) {
      await config.setFlagOverride({
        idempotencyKey: `${idempotencyKey.slice(0, 120)}.${i}`,
        layer: "global",
        key: w.key,
        value: w.value,
        reason,
      });
      done.push(w.key);
    }
  } catch (e) {
    if (done.length > 0) {
      const changes = plan.changes.filter((c) => done.includes(c.field));
      await logOperatorActionQuietly(
        a,
        null,
        "ai.provider_switch.partly_changed",
        bodyOf(changes, reason),
        {
          key: "ai.provider.switch",
          before: sideOf(changes, "before"),
          after: sideOf(changes, "after"),
        },
      );
    }
    throw e;
  }
}
