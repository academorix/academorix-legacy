/*
 * Assistant quality as named modes (AI-L7, ACA-1515): Fast, Balanced and Smart, never a model
 * name. The academy picks its default and may lock it (locked = members can't pick another mode).
 * The engine maps a mode to one of its model tiers (services/platform/ai/src/modules/ai/functions/routing.function.ts
 * `QUALITY_MODE_TIER`); nothing a person sees, sends or reads back names a model.
 *
 * Pure: the server decides (services/platform/ai/src/modules/ai/functions/quality-modes.ts), the apps only present its
 * answer. A mode the lock does not allow is refused on the server whatever the client sends.
 */

// An explicit union (not `(typeof X)[number]`): the Encore parser reads it as a wire type.
export type AssistantQualityMode = "fast" | "balanced" | "smart";

/** Every mode, in the order the apps show them (quickest first). */
export const ASSISTANT_QUALITY_MODES: readonly AssistantQualityMode[] = [
  "fast",
  "balanced",
  "smart",
];

/** The mode an academy starts with. */
export const DEFAULT_ASSISTANT_QUALITY_MODE: AssistantQualityMode = "balanced";

export const isAssistantQualityMode = (v: unknown): v is AssistantQualityMode =>
  v === "fast" || v === "balanced" || v === "smart";

/** A stored academy default that is not a mode reads as the starting mode. */
export const academyQualityMode = (v: unknown): AssistantQualityMode =>
  isAssistantQualityMode(v) ? v : DEFAULT_ASSISTANT_QUALITY_MODE;

/** The server's decision for one question. */
export type QualityModeDecision =
  | { ok: true; mode: AssistantQualityMode }
  | {
      ok: false;
      /** `unknown`: not a mode at all. `locked`: the academy locked another mode. */
      reason: "unknown" | "locked";
    };

/**
 * The mode a question runs in. Nothing asked (absent, null or "") → the academy's default. A value
 * that is not a mode is refused (`unknown`). While the academy locks its default, any other mode is
 * refused (`locked`), never silently replaced, so a stale or edited client learns it at once.
 */
export function decideQualityMode(input: {
  requested: unknown;
  academyDefault: unknown;
  locked: boolean;
}): QualityModeDecision {
  const academy = academyQualityMode(input.academyDefault);
  const r = input.requested;
  if (r === undefined || r === null || r === "") return { ok: true, mode: academy };
  if (!isAssistantQualityMode(r)) return { ok: false, reason: "unknown" };
  if (input.locked && r !== academy) return { ok: false, reason: "locked" };
  return { ok: true, mode: r };
}

/** `GET /ai/quality-modes`: what the academy chose and what the caller may do with it. */
export interface AssistantQualityModesView {
  /** Every mode, quickest first. */
  modes: AssistantQualityMode[];
  /** The academy's default mode. */
  academyDefault: AssistantQualityMode;
  /** The academy locked its default: members can't pick another mode. */
  locked: boolean;
  /** The caller may pick a mode in the composer (false while locked). */
  canChoose: boolean;
  /** The caller may change the default and the lock (`settings.tenant.edit`, the server's answer). */
  canManage: boolean;
}

/**
 * What the composer sends with a question: the academy's mode while it is locked (or nothing was
 * picked), else the person's pick. The server decides again; this only keeps the picker honest.
 */
export const composerQualityMode = (
  view: Pick<AssistantQualityModesView, "academyDefault" | "locked">,
  picked: AssistantQualityMode | null,
): AssistantQualityMode => (view.locked || picked === null ? view.academyDefault : picked);

/** A trait on a three-step scale: 1 = least, 3 = most. */
export type QualityModeLevel = 1 | 2 | 3;

/**
 * How each mode trades speed, answer quality and cost, on a three-step scale, for the settings
 * cards. Relative words only: what a question costs in credits is the ledger's (ADR 0038), never
 * promised here.
 */
export const QUALITY_MODE_TRAITS: Readonly<
  Record<
    AssistantQualityMode,
    { speed: QualityModeLevel; quality: QualityModeLevel; cost: QualityModeLevel }
  >
> = {
  fast: { speed: 3, quality: 1, cost: 1 },
  balanced: { speed: 2, quality: 2, cost: 2 },
  smart: { speed: 1, quality: 3, cost: 3 },
};
