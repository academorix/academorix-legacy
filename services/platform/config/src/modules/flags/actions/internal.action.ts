/**
 * config's internal (operator and service) endpoints: flag overrides, release policy, platform
 * status, attestations, and the module answer the shared gates read (`moduleFlag`, with the kill
 * switch and `academyOff`).
 */
import {
  ATTESTATION_KEYS,
  ATTESTATIONS,
  attestationChange,
  attestationStatus,
  attestationWriteProblem,
  CARVE_WRITE_REFUSAL_TEXT,
  carveWriteRefusal,
  FLAG_CATALOGUE,
  isFailClosedCarve,
  flagValueProblem,
  isTypeModule,
  isVersion,
  overrideRefusal,
  TYPE_MODULES,
  type AttestationStatus,
  type ConfigPlatform,
  type FlagLayer,
  type PlatformStatus,
  type ReleasePolicy,
} from "@academorix/api";
import { fromPublicId, toPublicId, tryFromPublicId, uuidv7 } from "@academorix/db";
import { api, APIError, type Header } from "encore.dev/api";
import { error, info } from "encore.dev/log";
import { getAuthData } from "~encore/auth";
import { community, tenancy } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { coded, guard, withCode } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { typeGateSink } from "#lib/module-gate";
import { reasonRule, validOperatorReason } from "#lib/operator-authority";
import { OPERATOR_FACTOR_REQUIRED, operatorFactorSatisfied } from "#lib/support-access";
import { readType, typeVerdict } from "#lib/type-gate";
import { academyCapabilityOn, killSwitchOf } from "../../../../../service-kit/flag-answer";
import { publishOverrideChanged, recordAudit } from "../../config/functions/audit-publish.function";
import {
  INCIDENT_ONLY_OFF_REFUSAL,
  incidentOnlyOffRefused,
} from "../../config/functions/incident-only-off";
import { idempotencyStore } from "../../../infra/cache";
import {
  carveEverOn,
  carveGuardActive,
  changeHistory,
  effectiveFlags,
  flagEnv,
  inLayer,
  globalOverrides,
  isPlatform,
  latestAttestationRows,
  listOverrides,
  platformStatus,
  releasePolicies,
  tenantOverrides,
  type SeenGlobal,
  writeAttestation,
  writeOverride,
  writePlatformStatus,
  writeReleasePolicy,
} from "../services/store.service";

/*
 * Operator surface (expose: false). The operator console (specs 046 / PENDING #13) calls these;
 * every call must carry the Operator Flag on AuthData (`operator: true`), which no academy member
 * has. Writes take an `Idempotency-Key`, deduped 24h per operator (Requirement 4.6).
 *
 *   POST /internal/config/overrides         set (value) or remove (null) one flag override
 *   POST /internal/config/overrides/list    the overrides stored at one layer / subject
 *   POST /internal/config/release-policy    one platform's minimum / force-update versions
 *   POST /internal/config/status            operational | maintenance (+ message, until)
 *   POST /internal/config/history           flag override history, or release / status history
 *   POST /internal/config/attestations      the attestation flags: status and newest record
 *
 * An attestation flag (`ATTESTATIONS` in @academorix/api, ACA-2587) is switched on only with the
 * version of the statement the operator confirmed (`attestedVersion`, the version in force); the
 * write appends a `flag_attestations` row (who, when, which version) in the same transaction, and
 * switching it off appends a withdrawal. It reads on only while that record holds (store.ts).
 *
 * Who may make which change (roster capability), the fresh second factor and the reason of a
 * flag (its length is the platform rule `ops.reason.*`, read by support) are decided where the
 * operator's request arrives: support's exposed endpoints (support/authority.ts). Nothing here is reachable from outside the backend. The
 * release policy and the platform status check their reason here too, because the history row
 * they append is the only record of it.
 *
 * An override write is closed over the catalogue (unknown key → invalid_argument naming it; a
 * layer the key doesn't allow → failed_precondition), appends a history row in the same
 * transaction, publishes `flag-override-changed`, and — for the tenant layer — records
 * `feature_flag.overridden` in that academy's audit log (Requirement 4.4).
 */

type Idem = { idempotencyKey: Header<"Idempotency-Key"> };

function operator(): AuthData {
  const a = getAuthData() as AuthData | null;
  if (!a?.operator || a.actingFor)
    throw coded.permissionDenied("config_platform_operators_only", "platform operators only");
  // Criterion 5.3 (spec 046): an operator action needs a second factor on this sign-in.
  if (!operatorFactorSatisfied(a))
    throw coded.permissionDenied("config_operator_factor_required", OPERATOR_FACTOR_REQUIRED);
  return a;
}

export interface WriteOverrideRequest extends Idem {
  layer: FlagLayer;
  /** `ten_…` — required for the tenant layer. */
  tenantId?: string;
  /** `usr_…` — required for the user layer. */
  userId?: string;
  key: string;
  /** The new value (catalogue type), or null to remove the override. */
  value: boolean | number | string | null;
  reason: string;
  /**
   * An attestation flag (`ATTESTATIONS`, ACA-2587) switched on: the version of the statement the
   * operator was shown and confirmed. Required then, and it must be the version in force.
   */
  attestedVersion?: string;
}

/** The attestation row a write appended (ids and the version only). */
export interface WrittenAttestation {
  id: string;
  state: "attested" | "withdrawn";
  version: string;
}

export interface WriteOverrideResult {
  layer: FlagLayer;
  subject: string | null;
  key: string;
  before: boolean | number | string | null;
  after: boolean | number | string | null;
  /** The attestation row this write appended; null for every other flag, or when none was due. */
  attestation: WrittenAttestation | null;
}

const scalar = (v: unknown): boolean | number | string | null =>
  typeof v === "boolean" || typeof v === "number" || typeof v === "string" ? v : null;

function subjectOf(req: { layer: FlagLayer; tenantId?: string; userId?: string }): {
  tenantID: string | null;
  userUuid: string | null;
  subject: string | null;
} {
  if (req.layer === "tenant") {
    if (!req.tenantId || !tryFromPublicId("tenant", req.tenantId))
      throw coded.invalidArgument(
        "config_tenantid_ten_is_required_for_tenant",
        "tenantId (ten_…) is required for the tenant layer",
      );
    return { tenantID: req.tenantId, userUuid: null, subject: req.tenantId };
  }
  if (req.layer === "user") {
    const uuid = req.userId ? tryFromPublicId("user", req.userId) : null;
    if (!uuid)
      throw coded.invalidArgument(
        "config_userid_usr_is_required_for_user",
        "userId (usr_…) is required for the user layer",
      );
    return { tenantID: null, userUuid: uuid, subject: req.userId! };
  }
  return { tenantID: null, userUuid: null, subject: null };
}

/**
 * The academy community's release gate (spec 055, PR 874): it is switched on per academy, and
 * only once that academy names a moderation contact and has someone on the safeguarding lead
 * rota. Turning it on for every academy at once (the global layer) is refused.
 */
async function communityGate(
  a: AuthData,
  req: WriteOverrideRequest,
  tenantID: string | null,
): Promise<void> {
  if (req.key !== "community" || req.value !== true) return;
  if (req.layer !== "tenant" || !tenantID)
    throw coded.failedPrecondition(
      "config_community_one_academy_at_a_time",
      "Switch the community on for one academy at a time",
    );
  const r = await community.readinessForSwitch({ authData: { ...a, tenantID } });
  if (!r.ready) throw coded.failedPrecondition("config_community_needs_readiness", r.reason);
}

/** DPIA condition 2: AI inference outside the assessed location needs the assessment revised. */
export const GLOBAL_GEO_NEEDS_ASSESSMENT =
  "Inference in any geography needs the AI assessment revised first: turn on ai.anthropic.globalAssessed";

/** ACA-2587: an attestation switched on names the version of the statement confirmed. */
export const ATTESTATION_VERSION_REQUIRED =
  "Confirm the attestation statement: switching this on records the version you confirmed";

/** ACA-2587: the statement changed since the console loaded it. */
export const ATTESTATION_VERSION_STALE =
  "The attestation statement has a newer version. Reload the flags, read it, and confirm again";

/** The attestation row a write appends (`attestationChange`), with its id; null when none is due. */
function attestationRowDue(
  key: string,
  before: unknown,
  value: unknown,
): WrittenAttestation | null {
  const change = attestationChange(key, before, value);
  return change ? { id: uuidv7(), ...change } : null;
}

export const setFlagOverride = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/config/overrides",
    tags: ["writes-as-caller"],
  },
  async (req: WriteOverrideRequest): Promise<WriteOverrideResult> =>
    guard(async () => {
      const a = operator();
      const refusal = overrideRefusal(FLAG_CATALOGUE, req.key, req.layer, req.value);
      if (refusal === "unknown_key")
        throw coded.invalidArgument("config_unknown_flag_key", `unknown flag key "${req.key}"`);
      if (refusal === "not_overridable")
        throw coded.failedPrecondition(
          "config_flag_cannot_be_overridden_at_layer",
          `flag "${req.key}" cannot be overridden at the ${req.layer} layer`,
        );
      if (refusal === "wrong_type")
        throw coded.invalidArgument(
          "config_flag_takes",
          `flag "${req.key}" takes a ${FLAG_CATALOGUE[req.key as keyof typeof FLAG_CATALOGUE].type}`,
        );
      const reason = req.reason.trim();
      if (!reason) throw coded.invalidArgument("config_reason_is_required", "a reason is required");
      // ACA-3161 (CTO 2 Dec): a carve flag with no copy-back is never turned on, at any layer, and
      // once it was on it is never turned off (the old service would serve stale rows).
      if (isFailClosedCarve(req.key) && carveGuardActive()) {
        const everOn = req.value === true ? false : await carveEverOn(req.key);
        const carve = carveWriteRefusal(req.key, req.value, everOn);
        if (carve === "carve_on_without_copy_back")
          throw coded.failedPrecondition(
            "config_carve_has_no_copy_back",
            CARVE_WRITE_REFUSAL_TEXT[carve],
          );
        if (carve === "carve_off_after_on")
          throw coded.failedPrecondition(
            "config_carve_off_after_on_refused",
            CARVE_WRITE_REFUSAL_TEXT[carve],
          );
      }
      // ACA-2919: the revoked-before check goes off only through the Ops incident pause, which
      // turns it back on by itself after 60 minutes; never through a plain "off" here.
      if (incidentOnlyOffRefused(req.key, req.value))
        throw coded.failedPrecondition(
          "config_token_revocation_check_pause_instead",
          INCIDENT_ONLY_OFF_REFUSAL,
        );
      // A text flag that is really a value (a model id, a token cap, a domain list) is checked
      // against its shape: a typo is refused here, with the field named, instead of being read
      // as "unset" later by the code that uses the flag.
      const problem = flagValueProblem(
        FLAG_CATALOGUE[req.key as keyof typeof FLAG_CATALOGUE],
        req.value,
      );
      if (problem)
        throw withCode(
          APIError.invalidArgument(`flag "${req.key}": ${problem}`).withDetails({
            fields: [{ field: "value", message: problem }],
          }),
          "config_flag_value_invalid",
        );
      // DPIA condition 2: AI inference in any geography needs the assessment revised first.
      if (
        req.key === "ai.anthropic.inferenceGeo" &&
        typeof req.value === "string" &&
        req.value.trim() === "global"
      ) {
        const { source, values } = await effectiveFlags(null);
        if (!(source === "store" && values["ai.anthropic.globalAssessed"] === true))
          throw coded.failedPrecondition(
            "config_global_geo_needs_assessment",
            GLOBAL_GEO_NEEDS_ASSESSMENT,
          );
      }
      // ACA-2587: switching an attestation on records the version of the statement confirmed;
      // a console showing an older statement is refused, so it reloads and shows the new one.
      const attestationProblem = attestationWriteProblem(req.key, req.value, req.attestedVersion);
      if (attestationProblem === "version_required")
        throw withCode(
          APIError.invalidArgument(ATTESTATION_VERSION_REQUIRED).withDetails({
            fields: [{ field: "attestedVersion", message: ATTESTATION_VERSION_REQUIRED }],
          }),
          "config_attestation_version_required",
        );
      if (attestationProblem === "version_stale")
        throw coded.failedPrecondition(
          "config_attestation_version_stale",
          ATTESTATION_VERSION_STALE,
        );
      const who = subjectOf(req);
      await communityGate(a, req, who.tenantID);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.userID,
          actor: idempotencyActor(a),
          op: "setFlagOverride",
          key: req.idempotencyKey,
        },
        async (): Promise<WriteOverrideResult> => {
          const actorUuid = fromPublicId("user", a.userID);
          const historyId = uuidv7();
          const { before, attestation } = await inLayer(req.layer, who.tenantID, async (em) => {
            const written = await writeOverride(em, {
              layer: req.layer,
              tenantUuid: who.tenantID ? fromPublicId("tenant", who.tenantID) : null,
              userUuid: who.userUuid,
              key: req.key,
              value: req.value,
              actorUuid,
              reason,
              idempotencyKey: req.idempotencyKey,
              historyId,
            });
            // The attestation row joins the same transaction: who, when, which version.
            const due = attestationRowDue(req.key, written.before, req.value);
            if (due)
              await writeAttestation(em, {
                id: due.id,
                key: req.key,
                state: due.state,
                version: due.version,
                historyId,
                actorUuid,
              });
            return { before: written.before, attestation: due };
          });
          const result: WriteOverrideResult = {
            layer: req.layer,
            subject: who.subject,
            key: req.key,
            before: scalar(before),
            after: req.value,
            attestation,
          };
          await announce(a, result, reason, req.idempotencyKey);
          return result;
        },
      );
    }),
);

/** After the commit: the change event and, for one academy, its audit log. Best effort. */
async function announce(
  a: AuthData,
  r: WriteOverrideResult,
  reason: string,
  idempotencyKey: string,
): Promise<void> {
  const json = (v: unknown) => (v === null ? null : JSON.stringify(v));
  try {
    await publishOverrideChanged({
      version: 1,
      layer: r.layer,
      subject: r.subject,
      key: r.key,
      before: json(r.before),
      after: json(r.after),
      actorUserId: a.userID,
      occurredAt: new Date().toISOString(),
    });
    if (r.layer === "tenant" && r.subject) {
      const root = await tenancy.rootScope({ authData: { ...a, tenantID: r.subject } });
      await recordAudit(a, r.subject, {
        action: "feature_flag.overridden",
        scopePath: root.path,
        target: { type: "settings", id: `flag:${r.key}`, label: r.key },
        changes: [
          {
            field: r.key,
            ...(r.before === null ? {} : { before: r.before }),
            ...(r.after === null ? {} : { after: r.after }),
            class: "internal",
          },
        ],
        reason,
        idempotencyKey,
      });
    }
  } catch (e) {
    // The override and its history row are committed; the history is the durable record.
    error("config: override change not announced", {
      key: r.key,
      layer: r.layer,
      error: e instanceof Error ? e.name : "unknown",
    });
  }
}

export interface ListOverridesRequest {
  layer: FlagLayer;
  tenantId?: string;
  userId?: string;
}

export const listFlagOverrides = api(
  { expose: false, auth: true, method: "POST", path: "/internal/config/overrides/list" },
  async (
    req: ListOverridesRequest,
  ): Promise<{
    overrides: { key: string; value: boolean | number | string | null; updatedAt: string }[];
  }> =>
    guard(async () => {
      operator();
      const who = subjectOf(req);
      const rows = await listOverrides(req.layer, who.tenantID, who.userUuid);
      return { overrides: rows.map((r) => ({ ...r, value: scalar(r.value) })) };
    }),
);

/** One attestation flag as it stands (ACA-2587): what it attests to, and the newest record. */
export interface FlagAttestationState {
  key: string;
  /** The document it is about (repository path). */
  document: string;
  /** The version of the statement in force: what a new attestation confirms. */
  version: string;
  /** The statement the operator confirms, in English, exactly as shown. */
  statement: string;
  /** current · legacy (on before versioning, nobody named) · stale (asked again) · off. */
  status: AttestationStatus;
  /** The newest record; null when there is none (never attested, or legacy). */
  record: {
    id: string;
    state: "attested" | "withdrawn";
    version: string;
    /** The operator who made it (`usr_…`). */
    actorUserId: string;
    at: string;
  } | null;
}

/**
 * Every attestation flag with its status and newest record, for the Ops console's flag list
 * (support `operatorFlags`). Operators only. Ids, versions and times: no name, no reason (the
 * reason stays in the override history).
 */
export const listFlagAttestations = api(
  { expose: false, auth: true, method: "POST", path: "/internal/config/attestations" },
  async (): Promise<{ attestations: FlagAttestationState[] }> =>
    guard(async () => {
      operator();
      const [global, rows] = await Promise.all([globalOverrides(), latestAttestationRows()]);
      const latest = new Map(rows.map((r) => [r.key, r]));
      const attestations = ATTESTATION_KEYS.map((key): FlagAttestationState => {
        const def = ATTESTATIONS[key];
        const row = latest.get(key) ?? null;
        return {
          key,
          document: def.document,
          version: def.version,
          statement: def.statement,
          status: attestationStatus(def, global[key], row),
          record: row
            ? {
                id: row.id,
                state: row.state,
                version: row.version,
                actorUserId: toPublicId("user", row.actor),
                at: row.at,
              }
            : null,
        };
      });
      return { attestations };
    }),
);

/*
 * The operator's reason on the two platform writes below. Their only caller is the support
 * service's Ops endpoints (`setOperatorRelease` in support/ops-platform.ts calls
 * `setReleasePolicy`; `setAnnouncement` in support/operator-console.ts calls `setPlatformStatus`),
 * which read the live platform rule `ops.reason.minLength` / `.maxLength` (support
 * `operatorReasonRule`) and send it with the request. Config applies the same rule again rather
 * than reading the Settings Service itself (settings already calls config). `reasonRule`
 * re-applies the bounds, so a rule sent here never takes the shortest reason below 10; a call
 * without one gets the defaults, 10–500.
 */
function callerReasonRule(req: { reasonRule?: { min: number; max: number } }) {
  return reasonRule(req.reasonRule?.min, req.reasonRule?.max);
}

export interface ReleasePolicyRequest extends Idem {
  platform: ConfigPlatform;
  minimumVersion: string;
  forceUpdateBelow: string;
  updateUrl: string | null;
  /** Why (the live operator reason rule, 10–500 by default): kept in `platform_change_history`. */
  reason: string;
  /** The live `ops.reason.*` rule the caller checked `reason` against (see `callerReasonRule`). */
  reasonRule?: { min: number; max: number };
}

export const setReleasePolicy = api(
  { expose: false, auth: true, method: "POST", path: "/internal/config/release-policy" },
  async (
    req: ReleasePolicyRequest,
  ): Promise<{ policy: ReleasePolicy; before: ReleasePolicy | null }> =>
    guard(async () => {
      const a = operator();
      const reason = validOperatorReason(req.reason, callerReasonRule(req));
      if (!isPlatform(req.platform))
        throw coded.invalidArgument("config_unknown_platform", "unknown platform");
      if (!isVersion(req.minimumVersion) || !isVersion(req.forceUpdateBelow))
        throw coded.invalidArgument(
          "config_versions_must_be_version_numbers",
          "versions must be version numbers",
        );
      if (req.updateUrl !== null && !req.updateUrl.startsWith("https://"))
        throw coded.invalidArgument("config_updateurl_must_be_https", "updateUrl must be https");
      return idempotent(
        idempotencyStore,
        {
          tenant: a.userID,
          actor: idempotencyActor(a),
          op: "setReleasePolicy",
          key: req.idempotencyKey,
        },
        async () => {
          const policy: ReleasePolicy = {
            platform: req.platform,
            minimumVersion: req.minimumVersion.trim(),
            forceUpdateBelow: req.forceUpdateBelow.trim(),
            updateUrl: req.updateUrl,
          };
          const { before } = await writeReleasePolicy({
            ...policy,
            actorUuid: fromPublicId("user", a.userID),
            reason,
            idempotencyKey: req.idempotencyKey,
            historyId: uuidv7(),
          });
          info("config: release policy changed", { ...policy, by: a.userID });
          return { policy, before };
        },
      );
    }),
);

export interface PlatformStatusRequest extends Idem {
  state: "operational" | "maintenance";
  message: string | null;
  until: string | null;
  /** Why (the live operator reason rule, 10–500 by default): kept in `platform_change_history`. */
  reason: string;
  /** The live `ops.reason.*` rule the caller checked `reason` against (see `callerReasonRule`). */
  reasonRule?: { min: number; max: number };
}

export const setPlatformStatus = api(
  { expose: false, auth: true, method: "POST", path: "/internal/config/status" },
  async (
    req: PlatformStatusRequest,
  ): Promise<{ status: PlatformStatus; before: PlatformStatus | null }> =>
    guard(async () => {
      const a = operator();
      const reason = validOperatorReason(req.reason, callerReasonRule(req));
      if (req.state !== "operational" && req.state !== "maintenance")
        throw coded.invalidArgument(
          "config_state_must_be_operational_or_maintenance",
          "state must be operational or maintenance",
        );
      if (req.until !== null && Number.isNaN(Date.parse(req.until)))
        throw coded.invalidArgument("config_until_must_be_iso_time", "until must be an ISO time");
      return idempotent(
        idempotencyStore,
        {
          tenant: a.userID,
          actor: idempotencyActor(a),
          op: "setPlatformStatus",
          key: req.idempotencyKey,
        },
        async () => {
          const status: PlatformStatus = {
            state: req.state,
            message: req.message?.trim() || null,
            until: req.until ? new Date(req.until).toISOString() : null,
          };
          const { before } = await writePlatformStatus({
            ...status,
            actorUuid: fromPublicId("user", a.userID),
            reason,
            idempotencyKey: req.idempotencyKey,
            historyId: uuidv7(),
          });
          info("config: platform status changed", { state: status.state, by: a.userID });
          return { status, before };
        },
      );
    }),
);

/**
 * One capability flag (e.g. `academyBranding`) as effective for the caller's own academy and
 * user — for an owning service's entitlement check (tenancy's theme save). Not operator-gated:
 * it answers the caller's own flags only; the plan half of the entitlement is the owner's check.
 */
export const capabilityFlag = api(
  { expose: false, auth: true, method: "POST", path: "/internal/config/capability" },
  async (req: {
    key: string;
  }): Promise<{
    on: boolean;
    /**
     * "store" when the answer was read from the flag store; "defaults" when the store could not
     * be read and the catalogue default was served. A kill switch trusts "store" only.
     */
    source: "store" | "defaults";
  }> =>
    guard(async () => {
      if (FLAG_CATALOGUE[req.key as keyof typeof FLAG_CATALOGUE]?.kind !== "capability")
        throw coded.invalidArgument(
          "config_is_not_capability_flag",
          `${req.key} is not a capability flag`,
        );
      const a = getAuthData() as AuthData | null;
      if (!a) throw coded.unauthenticated("config_sign_in", "sign in");
      const { source, values } = await effectiveFlags({ tenantID: a.tenantID, userID: a.userID });
      return { on: values[req.key as keyof typeof values] === true, source };
    }),
);

/**
 * Several boolean capability flags at once for the caller's own academy and user (one layering,
 * one read): the assistant's availability answer reads its `features` this way. Same rules as
 * `capabilityFlag`: every key must be a boolean capability (else invalid_argument), at most 40.
 */
export const capabilityFlags = api(
  { expose: false, auth: true, method: "POST", path: "/internal/config/capabilities" },
  async (req: { keys: string[] }): Promise<{ on: Record<string, boolean> }> =>
    guard(async () => {
      if (!Array.isArray(req.keys) || req.keys.length > 40)
        throw coded.invalidArgument(
          "config_keys_at_most_40_capability_flags",
          "keys: at most 40 capability flags",
        );
      for (const k of req.keys) {
        const def = FLAG_CATALOGUE[k as keyof typeof FLAG_CATALOGUE];
        if (def?.kind !== "capability" || def.type !== "boolean")
          throw coded.invalidArgument(
            "config_is_not_boolean_capability_flag",
            `${k} is not a boolean capability flag`,
          );
      }
      const a = getAuthData() as AuthData | null;
      if (!a) throw coded.unauthenticated("config_sign_in", "sign in");
      const { values } = await effectiveFlags({ tenantID: a.tenantID, userID: a.userID });
      const on: Record<string, boolean> = {};
      for (const k of req.keys) on[k] = values[k as keyof typeof values] === true;
      return { on };
    }),
);

/**
 * Several capability flags of any type at once for the caller's own academy and user, from ONE
 * flag-store read: a hot path (the AI engine, every model call) reads its dozen flags this way
 * instead of one call each. Same layering and the same answers as `capabilityFlag`,
 * `capabilityText` and `capabilityNumber` (a boolean is `=== true`, a string or "", a finite
 * number or 0), plus the read's `source`: a kill switch trusts "store" only. Every key must be a
 * capability flag (else invalid_argument), at most 40.
 */
export const capabilityValues = api(
  { expose: false, auth: true, method: "POST", path: "/internal/config/capability-values" },
  async (req: {
    keys: string[];
  }): Promise<{
    source: "store" | "defaults";
    on: Record<string, boolean>;
    text: Record<string, string>;
    number: Record<string, number>;
  }> =>
    guard(async () => {
      if (!Array.isArray(req.keys) || req.keys.length > 40)
        throw coded.invalidArgument(
          "config_keys_at_most_40_capability_flags",
          "keys: at most 40 capability flags",
        );
      for (const k of req.keys)
        if (FLAG_CATALOGUE[k as keyof typeof FLAG_CATALOGUE]?.kind !== "capability")
          throw coded.invalidArgument(
            "config_is_not_capability_flag",
            `${k} is not a capability flag`,
          );
      const a = getAuthData() as AuthData | null;
      if (!a) throw coded.unauthenticated("config_sign_in", "sign in");
      const { source, values } = await effectiveFlags({ tenantID: a.tenantID, userID: a.userID });
      const on: Record<string, boolean> = {};
      const text: Record<string, string> = {};
      const number: Record<string, number> = {};
      for (const k of req.keys) {
        const def = FLAG_CATALOGUE[k as keyof typeof FLAG_CATALOGUE];
        const v = values[k as keyof typeof values];
        if (def.type === "string") text[k] = typeof v === "string" ? v : "";
        else if (def.type === "number")
          number[k] = typeof v === "number" && Number.isFinite(v) ? v : 0;
        else on[k] = v === true;
      }
      return { source, on, text, number };
    }),
);

/**
 * The effective value of a string capability flag for the caller (e.g. the AI model id). Same
 * layering as `capabilityFlag`; a key that is not a string capability is invalid_argument.
 */
export const capabilityText = api(
  { expose: false, auth: true, method: "POST", path: "/internal/config/capability-text" },
  async (req: { key: string }): Promise<{ value: string }> =>
    guard(async () => {
      const def = FLAG_CATALOGUE[req.key as keyof typeof FLAG_CATALOGUE];
      if (def?.kind !== "capability" || def.type !== "string")
        throw coded.invalidArgument(
          "config_is_not_text_capability_flag",
          `${req.key} is not a text capability flag`,
        );
      const a = getAuthData() as AuthData | null;
      if (!a) throw coded.unauthenticated("config_sign_in", "sign in");
      const { values } = await effectiveFlags({ tenantID: a.tenantID, userID: a.userID });
      const v = values[req.key as keyof typeof values];
      return { value: typeof v === "string" ? v : "" };
    }),
);

/**
 * The effective value of a number capability flag for the caller (e.g. an academy's contracted
 * AI allowance). Same layering as `capabilityFlag`; a key that is not a number capability is
 * invalid_argument. A non-finite stored value reads as 0.
 */
export const capabilityNumber = api(
  { expose: false, auth: true, method: "POST", path: "/internal/config/capability-number" },
  async (req: { key: string }): Promise<{ value: number }> =>
    guard(async () => {
      const def = FLAG_CATALOGUE[req.key as keyof typeof FLAG_CATALOGUE];
      if (def?.kind !== "capability" || def.type !== "number")
        throw coded.invalidArgument(
          "config_is_not_number_capability_flag",
          `${req.key} is not a number capability flag`,
        );
      const a = getAuthData() as AuthData | null;
      if (!a) throw coded.unauthenticated("config_sign_in", "sign in");
      const { values } = await effectiveFlags({ tenantID: a.tenantID, userID: a.userID });
      const v = values[req.key as keyof typeof values];
      return { value: typeof v === "number" && Number.isFinite(v) ? v : 0 };
    }),
);

/**
 * A platform-wide capability flag (one no academy or user can override) as effective for the
 * platform: the global layer over the catalogue default. For work with no member behind it, such
 * as a public form or a cron (marketing's `marketing.crm.twenty`). A key that is not a boolean
 * capability, or that an academy or user can override, is invalid_argument: a per-academy flag is
 * never answered without its academy. `source` as for `capabilityFlag` (a gate trusts "store").
 */
export const platformCapabilityFlag = api(
  { expose: false, method: "POST", path: "/internal/config/platform-capability" },
  async (req: { key: string }): Promise<{ on: boolean; source: "store" | "defaults" }> =>
    guard(async () => {
      const def = FLAG_CATALOGUE[req.key as keyof typeof FLAG_CATALOGUE];
      if (
        def?.kind !== "capability" ||
        def.type !== "boolean" ||
        def.tenantOverridable ||
        def.userOverridable
      )
        throw coded.invalidArgument(
          "config_is_not_capability_flag",
          `${req.key} is not a platform-wide capability flag`,
        );
      const { source, values } = await effectiveFlags(null);
      return { on: values[req.key as keyof typeof values] === true, source };
    }),
);

/**
 * A per-academy boolean capability flag for a NAMED academy (ACA-683 #8d d4b, CTO 1 Dec), for work
 * with no member behind it (a cron, a sweep) as well as a caller in that academy: files' and
 * Showcase's `staffPhoto.hideUnacknowledgedPublished`, which an operator turns on for a pilot
 * academy first. The catalogue default, then the global layer, then the academy's own layer, and
 * OFF at either level is OFF (`academyCapabilityOn`): a stored global OFF is a kill switch no
 * academy ON overrides, and an academy's stored OFF beats a global ON. `on` is false whenever the
 * store could not be read (`source: "defaults"`). A key that is not a boolean capability an
 * academy can override (and a member can't) is invalid_argument; so is a tenantId that is no
 * `ten_…` id. Internal only: it answers a flag's value, nothing about the academy.
 */
export const academyCapabilityFlag = api(
  { expose: false, method: "POST", path: "/internal/config/academy-capability" },
  async (req: {
    key: string;
    tenantId: string;
  }): Promise<{ on: boolean; source: "store" | "defaults" }> =>
    guard(async () => {
      const def = FLAG_CATALOGUE[req.key as keyof typeof FLAG_CATALOGUE];
      if (
        def?.kind !== "capability" ||
        def.type !== "boolean" ||
        !def.tenantOverridable ||
        def.userOverridable
      )
        throw coded.invalidArgument(
          "config_is_not_capability_flag",
          `${req.key} is not a per-academy capability flag`,
        );
      if (!req.tenantId || !tryFromPublicId("tenant", req.tenantId))
        throw coded.invalidArgument(
          "config_tenantid_ten_is_required_for_tenant",
          "tenantId (ten_…) is required for the tenant layer",
        );
      const seen: SeenGlobal = { global: null };
      const { source, values } = await effectiveFlags(
        { tenantID: req.tenantId, userID: null },
        seen,
      );
      if (source !== "store") return { on: false, source };
      const layered = values[req.key as keyof typeof values];
      return { on: academyCapabilityOn(seen.global, layered, req.key), source };
    }),
);

/**
 * A platform-wide text capability flag (one no academy or user can override) as effective for the
 * platform: the global layer over the catalogue default. For work with no member behind it: a
 * cron, a purge, a tenant erasure (files' `video.storage.provider`). Same rules and the same
 * `source` as `platformCapabilityFlag`; a key that is not a string capability, or that an academy
 * or user can override, is invalid_argument.
 */
export const platformCapabilityText = api(
  { expose: false, method: "POST", path: "/internal/config/platform-capability-text" },
  async (req: { key: string }): Promise<{ value: string; source: "store" | "defaults" }> =>
    guard(async () => {
      const def = FLAG_CATALOGUE[req.key as keyof typeof FLAG_CATALOGUE];
      if (
        def?.kind !== "capability" ||
        def.type !== "string" ||
        def.tenantOverridable ||
        def.userOverridable
      )
        throw coded.invalidArgument(
          "config_is_not_text_capability_flag",
          `${req.key} is not a platform-wide text capability flag`,
        );
      const { source, values } = await effectiveFlags(null);
      const v = values[req.key as keyof typeof values];
      return { value: typeof v === "string" ? v : "", source };
    }),
);

/**
 * One module flag (e.g. `community`) as effective for the caller's own academy: catalogue default
 * for the environment, then the operator's overrides. For an owning service that must refuse a
 * module's calls while it is switched off, whatever the client shows (spec 055 CD-9). `on` is
 * false whenever the flag store could not be read (`source: "defaults"`). `killSwitch` is the
 * module's global layer as stored: "engaged" for a stored global OFF, "clear" otherwise, "unknown"
 * with the store unreadable; the shared server gate refuses every academy while it is engaged
 * and fails closed while it is unknown (services/platform/service-kit/flag-answer.ts, CTO ruling 30 Nov).
 * `academyOff` is true only when the store was read and the academy layer holds a stored OFF for
 * the module: the gate's reason "academy_off", which alone sends messaging's automatic reply to a
 * family who writes while the academy has messaging off (ACA-2889 follow-up). Never true for a
 * catalogue default, the business type or the kill switch.
 */
export const moduleFlag = api(
  { expose: false, auth: true, method: "POST", path: "/internal/config/module" },
  async (req: {
    key: string;
  }): Promise<{
    on: boolean;
    source: "store" | "defaults";
    killSwitch: "engaged" | "clear" | "unknown";
    /** Always answered (ACA-2909: required, so every path that builds this answer sets it). */
    academyOff: boolean;
  }> =>
    guard(async () => {
      if (FLAG_CATALOGUE[req.key as keyof typeof FLAG_CATALOGUE]?.kind !== "module")
        throw coded.invalidArgument("config_is_not_module_flag", `${req.key} is not a module flag`);
      const a = getAuthData() as AuthData | null;
      if (!a) throw coded.unauthenticated("sign_in_required", "sign in");
      const seen: SeenGlobal = { global: null };
      const { source, values } = await effectiveFlags(
        { tenantID: a.tenantID, userID: a.userID },
        seen,
      );
      // Fails closed: with the store unreadable only the catalogue default is known, and a default
      // of "on" must never bring back a module an operator switched off for this academy. A server
      // gate (community, the module-gated settings, notification categories) answers "off" then.
      const flagOn = source === "store" && values[req.key as keyof typeof values] === true;
      // The business type (CTO ruling 2, ACA-2583): a module the academy's type leaves out is off
      // unless an operator added it to the type for the academy, the Member Config's own rule.
      const on = flagOn && a.tenantID ? await typeLetsIn(a.tenantID, req.key) : flagOn;
      // A store answer carries the global layer it read; a defaults answer knows nothing of it.
      const killSwitch = killSwitchOf(source === "store" ? seen.global : null, req.key);
      // The academy's own stored OFF (the tenant layer as read), only from a store answer.
      const tenantLayer = source === "store" ? (seen.tenant ?? null) : null;
      const academyOff =
        tenantLayer !== null &&
        Object.hasOwn(tenantLayer, req.key) &&
        tenantLayer[req.key] === false;
      return { on, source, killSwitch, academyOff };
    }),
);

/**
 * Whether the academy's business type (plus the modules an operator added to it, kept in tenancy)
 * lets it have `key`. Only a type-governed module is asked about. No type known (no academy row, or
 * tenancy unreachable) narrows nothing, as the Member Config does: the type tailors the product
 * to the academy, while the flag above and each endpoint's own permission checks still decide.
 * Each such decision is reported like the type gate's (FIG-88, 28 Nov): one `module_type_unknown`
 * warn line with the module key, the reason and the academy id (services/platform/service-kit/type-gate.ts).
 */
async function typeLetsIn(tenantId: string, key: string): Promise<boolean> {
  if (!isTypeModule(key)) return true;
  const answer = await readType(
    async (id) => (await tenancy.typeModules({ tenantId: id })).academy,
    tenantId,
  );
  return typeVerdict(answer, key, tenantId, typeGateSink);
}

/**
 * The academy's stored tenant overrides of `true` for the type-governed modules (TYPE_MODULES):
 * the 18 Oct 2026 path, where such an override beat the business type. Read once per academy by
 * tenancy's move into "modules added to this type" (ACA-2583, `moveLegacyTypeOptIns`); nothing
 * else reads it. Module keys only.
 */
export const storedTypeOptIns = api(
  { expose: false, method: "POST", path: "/internal/config/type-opt-ins" },
  async (req: { tenantId: string }): Promise<{ modules: string[] }> =>
    guard(async () => {
      if (!tryFromPublicId("tenant", req.tenantId))
        throw coded.invalidArgument("config_tenant_id_invalid", "tenantId is not an academy id");
      const stored = await tenantOverrides(req.tenantId);
      return { modules: TYPE_MODULES.filter((k) => stored[k] === true) };
    }),
);

/** The platform status (banner / maintenance) and flag environment, for the ops console (#62). */
export const opsConfigState = api(
  { expose: false, auth: true, method: "POST", path: "/internal/config/ops-state" },
  async (): Promise<{ status: PlatformStatus; env: string; releases: ReleasePolicy[] }> =>
    guard(async () => {
      operator();
      const [status, releases] = await Promise.all([platformStatus(), releasePolicies()]);
      return { status, env: flagEnv(), releases };
    }),
);

export interface ConfigHistoryRequest {
  /** `flags` = every flag override change; `platform` = release policy and platform status. */
  source: "flags" | "platform";
  /** A key (`ai.engine`, `release.ios`, `platform.status`), or a prefix ending in `*`. */
  key?: string;
  /** `ten_…`: flag changes made for this academy. */
  tenantId?: string;
  /** `usr_…`: changes made by this operator. */
  actorId?: string;
  limit?: number;
}

export interface ConfigHistoryEntry {
  id: string;
  kind: "flag" | "release_policy" | "platform_status";
  key: string;
  layer: FlagLayer | null;
  /** `ten_…` for an academy override, `usr_…` for a user override, else null. */
  subject: string | null;
  /** JSON text of the value before / after (null = none / removed). */
  before: string | null;
  after: string | null;
  reason: string;
  /** `usr_…` of the operator. */
  actorId: string;
  at: string;
}

/**
 * The change history config keeps (append-only): every flag override change (`override_history`)
 * and every release-policy / platform-status change (`platform_change_history`), newest first,
 * filtered by key, academy and actor. Operators only; never served to an academy.
 */
export const configHistory = api(
  { expose: false, auth: true, method: "POST", path: "/internal/config/history" },
  async (req: ConfigHistoryRequest): Promise<{ entries: ConfigHistoryEntry[] }> =>
    guard(async () => {
      operator();
      if (req.source !== "flags" && req.source !== "platform")
        throw coded.invalidArgument("config_unknown_history_source", "unknown history source");
      const tenantUuid = req.tenantId ? tryFromPublicId("tenant", req.tenantId) : null;
      const actorUuid = req.actorId ? tryFromPublicId("user", req.actorId) : null;
      // A filter that is not an id matches nothing (never "no filter").
      if ((req.tenantId && !tenantUuid) || (req.actorId && !actorUuid)) return { entries: [] };
      const rows = await changeHistory({
        source: req.source,
        key: req.key ?? null,
        tenantUuid,
        actorUuid,
        limit: Math.max(1, Math.min(500, Math.trunc(req.limit ?? 200))),
      });
      const text = (v: unknown) => (v === null || v === undefined ? null : JSON.stringify(v));
      return {
        entries: rows.map((r) => ({
          id: r.id,
          kind: r.kind as ConfigHistoryEntry["kind"],
          key: r.key,
          layer: (r.layer as FlagLayer | null) ?? null,
          subject: r.subject ? toPublicId(r.layer === "user" ? "user" : "tenant", r.subject) : null,
          before: text(r.before),
          after: text(r.after),
          reason: r.reason,
          actorId: toPublicId("user", r.actor),
          at: r.at,
        })),
      };
    }),
);
