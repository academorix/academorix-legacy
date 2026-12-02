/**
 * Document types an academy switched off (ACA-2708, carried from ACA-1938), behind the platform flag
 * `care.safeguardingTypeMinimum` (OFF in production). With it on, a NEW document record, or a record
 * changed to another type, of a type the academy hides in `documents.hiddenTypes` is refused with
 * `people_document_type_off`; the safeguarding minimum (medical form, photo consent, other) is never
 * switched off, whatever is stored (`isDocumentTypeOff` in @academorix/domain). Records already on
 * file keep their type and stay editable, verifiable and replaceable as that type.
 *
 * Fails open on the list, closed on nothing: an unreadable flag reads as off (nothing refused, as
 * before), and an unreadable Settings Service serves the last set, then the Registry default
 * (nothing hidden). Neither can hide a safeguarding type.
 */
import { isDocumentTypeOff } from "@academorix/domain";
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

/** The setting that lists the document types an academy hides (people's settings-definitions.ts). */
export const HIDDEN_DOCUMENT_TYPES_KEY = "documents.hiddenTypes";

let client: Promise<SettingsClient> | null = null;
const getClient = () =>
  (client ??= consumerRegistry().then((registry) =>
    createSettingsClient({
      registry,
      fetch: () => settings.effectiveInternal({ scope: "tenant" }),
    }),
  ));

/** Drops an academy's cached hidden types when a setting changes (null: a platform value moved). */
export const _peopleDocumentTypeCache = new Subscription(
  settingsChanged,
  "people-document-type-cache",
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
export const documentTypeGate: { flag: () => Promise<boolean> } = {
  flag: async () => {
    try {
      const answer = await config.platformCapabilityFlag({ key: SAFEGUARDING_TYPE_MINIMUM_FLAG });
      return answer.source === "store" && answer.on;
    } catch (e) {
      warn("document type minimum: flag unreadable; no document type is refused", {
        error: e instanceof Error ? e.name : "error",
      });
      return false;
    }
  },
};

/**
 * Refuses a new record of a type the academy switched off (flag on only).
 *
 * @param tenantId - The caller's academy (from AuthData, never the request).
 * @param types - The types being created or changed to; `null` / `undefined` entries are skipped,
 *   so an update that keeps its type passes nothing.
 * @throws `people_document_type_off` (invalid_argument) for a hidden, non-minimum type.
 */
export async function requireDocumentTypesOn(
  tenantId: string,
  types: readonly (string | null | undefined)[],
): Promise<void> {
  const asked = types.filter((t): t is string => typeof t === "string");
  if (asked.length === 0) return;
  if (!(await documentTypeGate.flag())) return;
  const hidden = await (await getClient()).value(tenantId, HIDDEN_DOCUMENT_TYPES_KEY);
  if (asked.some((t) => isDocumentTypeOff(t, hidden)))
    throw coded.invalidArgument(
      "people_document_type_off",
      "This academy has switched that document type off",
    );
}

/** Drops every cached academy answer (tests, after a settings write in the same process). */
export async function forgetDocumentTypes(tenantId: string | null): Promise<void> {
  (await getClient()).invalidate(tenantId);
}
