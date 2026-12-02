import {
  ASSISTANT_QUALITY_MODES,
  academyQualityMode,
  decideQualityMode,
  isAssistantQualityMode,
  type AssistantQualityMode,
  type QualityModeDecision,
} from "@academorix/domain";
import { api, type Header } from "encore.dev/api";

import type { AuthData } from "../../../../../service-kit/auth-data";
import { can, requirePermission, tenantCaller } from "../../../../../service-kit/authz";
import { coded, guard } from "../../../../../service-kit/errors";
import { idempotent, idempotencyActor } from "../../../../../service-kit/idempotency";
import { recordAudit } from "./audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import { flags } from "./flag-reads.function";
import { flagOnFromStore } from "../../provider/functions/provider-policy.function";
import { QUALITY_MODE_CAPABILITIES } from "./routing.function";
import { aiConfig, saveQualityModes, type AiConfig } from "../actions/settings-read.action";

/*
 * Assistant quality as named modes (AI-L7, ACA-1515). A person asks in Fast, Balanced or Smart,
 * never a model name; the engine runs the mode's tier (routing.ts `QUALITY_MODE_TIER`), meters it on
 * the question's `ai_usage` rows (`quality_mode`) and audits it (`qualityMode`). The academy picks
 * the default mode and may lock it: while locked, a question in any other mode is refused here, on
 * the server, whatever the client sent (`ai_quality_mode_locked`), before anything is spent.
 *
 *   GET  /ai/quality-modes             the academy's default, the lock and what the caller may do
 *   PUT  /ai/quality-modes             owners / admins (`settings.tenant.edit`): default and lock
 *   POST /internal/ai/quality-mode     the mode a question would run in, as the caller (assistant)
 *
 * Off by default: `ai.assistant.qualityModes` (off everywhere, tenant-overridable, in no all-on
 * list). Only a flag-store answer opens it (a store that can't be read keeps it closed), and modes
 * are in effect only while the operator's `ai.routing.smallModel` is on too: with routing off every
 * text call runs on the main model (api.ts `routedModel`), so offering modes would promise a
 * difference that is not there. While off, the endpoints refuse (`ai_quality_modes_off`) and the
 * engine ignores any mode sent, so questions run exactly as before.
 */

export const QUALITY_MODES_FLAG = "ai.assistant.qualityModes";

export const QUALITY_MODES_OFF = "Assistant modes aren't switched on for this academy";
export const QUALITY_MODE_LOCKED =
  "Your academy set the Assistant's mode for everyone. Ask again in the academy's mode";
export const QUALITY_MODE_UNKNOWN = `Choose a mode: ${ASSISTANT_QUALITY_MODES.join(", ")}`;

/** Whether modes are in effect for the caller's academy: the flag (from the store) and routing. */
export async function qualityModesOn(): Promise<boolean> {
  try {
    const [modes, routing] = await Promise.all([
      flags.capabilityFlag({ key: "ai.assistant.qualityModes" }),
      flags.capabilityFlag({ key: "ai.routing.smallModel" }),
    ]);
    return flagOnFromStore(modes) && routing.on;
  } catch {
    // A flag store that can't be read keeps modes closed.
    return false;
  }
}

/** The mode of a decision, or the stable refusal (pure). */
export function modeOrRefuse(d: QualityModeDecision): AssistantQualityMode {
  if (d.ok) return d.mode;
  if (d.reason === "locked")
    throw coded.failedPrecondition("ai_quality_mode_locked", QUALITY_MODE_LOCKED);
  throw coded.invalidArgument("ai_quality_mode_unknown", QUALITY_MODE_UNKNOWN);
}

/**
 * The mode one engine call runs in (generate, stream and every step): null where no mode applies
 * (another capability than the Assistant's own answers, or modes off), else the academy's default
 * or the caller's allowed pick. Refuses a locked or unknown mode before any credit or limit.
 */
export async function qualityModeFor(
  capability: string | null,
  requested: unknown,
  cfg: Pick<AiConfig, "qualityMode" | "qualityModeLocked">,
): Promise<AssistantQualityMode | null> {
  if (!QUALITY_MODE_CAPABILITIES.includes((capability ?? "").trim())) return null;
  if (!(await qualityModesOn())) return null;
  return modeOrRefuse(
    decideQualityMode({
      requested,
      academyDefault: cfg.qualityMode,
      locked: cfg.qualityModeLocked === true,
    }),
  );
}

const rootOf = (a: AuthData) => a.grantedPaths[0]?.split(".")[0] ?? "academy";

/** `GET /ai/quality-modes` (explicit unions: the Encore parser reads wire types). */
export interface AiQualityModesWire {
  /** Every mode, quickest first. */
  modes: ("fast" | "balanced" | "smart")[];
  /** The academy's default mode. */
  academyDefault: "fast" | "balanced" | "smart";
  /** The academy locked its default for every member. */
  locked: boolean;
  /** The caller may pick a mode for their questions (false while locked). */
  canChoose: boolean;
  /** The caller may change the default and the lock (`settings.tenant.edit`). */
  canManage: boolean;
}

/** The view for a caller (pure). */
export function qualityModesView(
  cfg: Pick<AiConfig, "qualityMode" | "qualityModeLocked">,
  canManage: boolean,
): AiQualityModesWire {
  const locked = cfg.qualityModeLocked === true;
  return {
    modes: [...ASSISTANT_QUALITY_MODES],
    academyDefault: academyQualityMode(cfg.qualityMode),
    locked,
    canChoose: !locked,
    canManage,
  };
}

async function requireModesOn(): Promise<void> {
  if (!(await qualityModesOn()))
    throw coded.failedPrecondition("ai_quality_modes_off", QUALITY_MODES_OFF);
}

export const aiQualityModes = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/ai/quality-modes" },
  async (): Promise<AiQualityModesWire> =>
    guard(async () => {
      const a = tenantCaller();
      await requireModesOn();
      const cfg = await aiConfig(a.tenantID, null);
      return qualityModesView(cfg, can(a, "settings.tenant.edit", rootOf(a)));
    }),
);

interface UpdateAiQualityModesRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  /** The academy's default mode; absent or null keeps what is stored. */
  academyDefault?: string | null;
  /** Lock the default for every member; absent or null keeps what is stored. */
  locked?: boolean | null;
}

/** The checked change (pure): a mode word and / or a boolean, at least one of them. */
export function qualityModesChange(req: { academyDefault?: unknown; locked?: unknown }): {
  mode: AssistantQualityMode | null;
  locked: boolean | null;
} {
  const rawMode = req.academyDefault ?? null;
  const rawLocked = req.locked ?? null;
  let mode: AssistantQualityMode | null = null;
  if (rawMode !== null) {
    if (!isAssistantQualityMode(rawMode))
      throw coded.invalidArgument("ai_quality_mode_unknown", QUALITY_MODE_UNKNOWN);
    mode = rawMode;
  }
  let locked: boolean | null = null;
  if (rawLocked !== null) {
    if (typeof rawLocked !== "boolean")
      throw coded.invalidArgument("ai_quality_mode_unknown", "Choose whether the mode is locked");
    locked = rawLocked;
  }
  if (mode === null && locked === null)
    throw coded.invalidArgument("ai_quality_mode_unknown", "Choose a mode or the lock to change");
  return { mode, locked };
}

/** The audit rows of a change (pure): mode words and a boolean, only what changed. */
export function qualityModeChanges(
  before: Pick<AiQualityModesWire, "academyDefault" | "locked">,
  after: Pick<AiQualityModesWire, "academyDefault" | "locked">,
): { field: string; before: string | boolean; after: string | boolean; class: "public" }[] {
  return [
    ...(after.academyDefault !== before.academyDefault
      ? [
          {
            field: "qualityMode",
            before: before.academyDefault,
            after: after.academyDefault,
            class: "public" as const,
          },
        ]
      : []),
    ...(after.locked !== before.locked
      ? [
          {
            field: "qualityModeLocked",
            before: before.locked,
            after: after.locked,
            class: "public" as const,
          },
        ]
      : []),
  ];
}

export const updateAiQualityModes = api(
  { expose: true, sensitive: true, auth: true, method: "PUT", path: "/ai/quality-modes" },
  async (req: UpdateAiQualityModesRequest): Promise<AiQualityModesWire> =>
    guard(async () => {
      const a = tenantCaller();
      await requireModesOn();
      requirePermission(a, "settings.tenant.edit", rootOf(a));
      const change = qualityModesChange(req);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "updateAiQualityModes",
          key: req.idempotencyKey,
        },
        async () => {
          const prev = await aiConfig(a.tenantID, null);
          const before = qualityModesView(prev, true);
          await saveQualityModes(a.tenantID, a.userID, change);
          const after = {
            academyDefault: change.mode ?? before.academyDefault,
            locked: change.locked ?? before.locked,
          };
          // Mode words and a boolean only: never a model, a person or a question.
          const changes = qualityModeChanges(before, after);
          if (changes.length)
            await recordAudit(a, a.tenantID, {
              action: "ai_settings.changed",
              scopePath: rootOf(a),
              target: { type: "ai_settings", id: a.tenantID, label: "Academorix AI" },
              changes,
            });
          return qualityModesView(
            { qualityMode: after.academyDefault, qualityModeLocked: after.locked },
            true,
          );
        },
      );
    }),
);

/**
 * Internal, as the caller (the assistant, before a question is stored or started): the mode the
 * question would run in, or the same refusal the engine gives. `mode` null: no mode applies (modes
 * off), so the question runs as before. The engine checks again on every step.
 */
export const resolveQualityMode = api(
  { expose: false, auth: true, method: "POST", path: "/internal/ai/quality-mode" },
  async (req: {
    capability: string;
    requested?: string | null;
  }): Promise<{ mode: string | null }> =>
    guard(async () => {
      const a = tenantCaller();
      const cfg = await aiConfig(a.tenantID, null);
      return { mode: await qualityModeFor(req.capability, req.requested ?? null, cfg) };
    }),
);
