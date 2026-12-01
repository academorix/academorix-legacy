/**
 * Incident kinds an academy switched off (ACA-2708, carried from ACA-1938), behind the platform
 * flag `care.safeguardingTypeMinimum` (OFF in production). With it on, a NEW incident report of a
 * kind the academy switched off in `incidents.hiddenKinds` (Ops sets the platform default for
 * every academy, an academy its own) is refused with `safety_incident_kind_off`. Injury, illness
 * and other are the safeguarding minimum and are never switched off, whatever is stored
 * (`isIncidentKindOff` in @academorix/domain). Reports already on file keep their kind.
 *
 * An unreadable flag reads as off (nothing refused, as before); an unreadable Settings Service
 * serves the last set, then the Registry default (nothing switched off). Neither can switch off a
 * kind of the safeguarding minimum.
 */
import { isIncidentKindOff } from "@academorix/domain";
import { warn } from "encore.dev/log";
import { Subscription } from "encore.dev/pubsub";
import { config, settings } from "~encore/clients";

import { coded } from "../../../../../../platform/service-kit/errors";
import { SAFEGUARDING_TYPE_MINIMUM_FLAG } from "../../../../../../platform/service-kit/safeguarding-type-minimum";
import {
  consumerRegistry,
  createSettingsClient,
  type SettingsClient,
} from "../../../../../../platform/service-kit/settings-client";
import { settingsChanged } from "../../../../../../platform/settings/src/infra/topics";
import { HIDDEN_INCIDENT_KINDS_KEY } from "../../safety_admin/functions/settings-definitions.function";

let client: Promise<SettingsClient> | null = null;
const getClient = () =>
  (client ??= consumerRegistry().then((registry) =>
    createSettingsClient({
      registry,
      fetch: () => settings.effectiveInternal({ scope: "tenant" }),
    }),
  ));

/** Drops an academy's cached kinds when a setting changes (null: a platform value moved). */
export const _safetyIncidentKindCache = new Subscription(
  settingsChanged,
  "safety-incident-kind-cache",
  {
    handler: async (e) => {
      (await getClient()).invalidate(e.tenantId);
    },
  },
);

/**
 * Where the flag is read; a test switches it in its own process by replacing `flag`. True only for
 * an answer from the flag store that says on.
 */
export const incidentKindGate: { flag: () => Promise<boolean> } = {
  flag: async () => {
    try {
      const answer = await config.platformCapabilityFlag({ key: SAFEGUARDING_TYPE_MINIMUM_FLAG });
      return answer.source === "store" && answer.on;
    } catch (e) {
      warn("incident kind minimum: flag unreadable; no incident kind is refused", {
        error: e instanceof Error ? e.name : "error",
      });
      return false;
    }
  },
};

/**
 * Refuses a new report of a kind the academy switched off (flag on only).
 *
 * @param tenantId - The caller's academy (from AuthData, never the request).
 * @param kind - The kind asked for; an unknown kind passes here (the report's own check refuses it).
 * @throws `safety_incident_kind_off` (invalid_argument) for a switched-off, non-minimum kind.
 */
export async function requireIncidentKindOn(tenantId: string, kind: string): Promise<void> {
  if (!(await incidentKindGate.flag())) return;
  const hidden = await (await getClient()).value(tenantId, HIDDEN_INCIDENT_KINDS_KEY);
  if (isIncidentKindOff(kind, hidden))
    throw coded.invalidArgument(
      "safety_incident_kind_off",
      "This academy has switched that kind of incident off",
    );
}

/** Drops every cached academy answer (tests, after a settings write in the same process). */
export async function forgetIncidentKinds(tenantId: string | null): Promise<void> {
  (await getClient()).invalidate(tenantId);
}
