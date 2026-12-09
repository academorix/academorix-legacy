import { toPublicId, withGlobal } from "@academorix/db";
import {
  AI_NOTICE_VERSION,
  VIDEO_OUTSIDE_US_WORDING_VERSION,
  academyQualityMode,
  type AssistantQualityMode,
} from "@academorix/domain";
import { api } from "encore.dev/api";
import { settings } from "~encore/clients";

import { guard } from "#lib/errors";
import { getOrm } from "../../../database/orm";
import {
  AI_PROVIDER_IDS,
  capFromSetting,
  capToSetting,
  QUALITY_MODE_KEY,
  QUALITY_MODE_LOCKED_KEY,
  VIDEO_OUTSIDE_US_KEY,
  VIDEO_WORDING_KEY,
} from "../functions/settings-definitions.function";

/*
 * ai's switches from the Settings Service (row 2.8). A key the academy has never saved there
 * (row version 0) still reads the former `ai_settings` row until `moveAiToRegistry` has copied it,
 * so deploy order changes nothing. Read per call (no cache): the engine's kill switch must follow
 * the saved value at once.
 */

export interface AiConfig {
  enabled: boolean;
  provider: string;
  monthlyCap: number | null;
  /** The AI notice version an admin accepted (written only by PUT /ai/settings); null if none. */
  noticeAccepted?: string | null;
  /** `ai.video.ask.outsideUs`: match video AI for an academy outside the US (ACA-1422). */
  videoOutsideUs?: boolean;
  /** The video words version an admin accepted when turning it on; null if none. */
  videoWordingAccepted?: string | null;
  /** The Assistant's default quality mode (ACA-1515); Balanced until an admin picks one. */
  qualityMode?: AssistantQualityMode;
  /** The academy locked its quality mode for every member (ACA-1515). */
  qualityModeLocked?: boolean;
}

export const KEYS = {
  enabled: "ai.enabled",
  provider: "ai.provider",
  cap: "ai.monthlyCap",
  notice: "ai.noticeAccepted",
  videoOutsideUs: VIDEO_OUTSIDE_US_KEY,
  videoWording: VIDEO_WORDING_KEY,
  qualityMode: QUALITY_MODE_KEY,
  qualityModeLocked: QUALITY_MODE_LOCKED_KEY,
} as const;

/**
 * Whether AI runs for the academy: its switch on AND the current notice accepted (DPIA notice,
 * F1 / F6 of the 2026-11-12 review). A switch saved some other way, or an acceptance of an older
 * notice version, reads as off until an admin accepts the current notice in Settings → AI.
 */
export const aiRuns = (c: AiConfig): boolean => c.enabled && c.noticeAccepted === AI_NOTICE_VERSION;

/**
 * The switch is on and an admin accepted a notice, but not the current one (the notice changed
 * since, addendum decision D3): AI is paused until an owner or admin accepts the new version.
 * Settings → AI says so instead of a plain "off".
 */
export const noticeOutdated = (c: AiConfig): boolean =>
  c.enabled && !!c.noticeAccepted && c.noticeAccepted !== AI_NOTICE_VERSION;

/**
 * The version of the words an owner or admin reads before turning on match video AI outside the US
 * (CTO decision 26 Nov 2026 on ACA-1422). It lives in @academorix/domain (ACA-2499): the console
 * sends the version of the words its own build shows and the server checks it against this same
 * constant, so a console still showing older words is refused (`ai_video_wording_required`).
 */
export { VIDEO_OUTSIDE_US_WORDING_VERSION };

/**
 * Whether match video AI ("Ask about this match", video summaries) may run for an academy whose
 * data region is not the US: its switch on AND the current words accepted. A switch saved some
 * other way, or an acceptance of older words, reads as off. Region, flags, the platform/ai gate,
 * the minors rule and per-child consent are checked by the assistant on top of this.
 */
export const videoOutsideUsOn = (c: AiConfig): boolean =>
  c.videoOutsideUs === true && c.videoWordingAccepted === VIDEO_OUTSIDE_US_WORDING_VERSION;

/** The switch is on but older words were accepted: paused until an admin accepts the new ones. */
export const videoWordingOutdated = (c: AiConfig): boolean =>
  c.videoOutsideUs === true &&
  !!c.videoWordingAccepted &&
  c.videoWordingAccepted !== VIDEO_OUTSIDE_US_WORDING_VERSION;

/** Pure: the registry entries (rowVersion > 0 = saved) over the former row over the defaults. */
export function resolveAiConfig(
  entries: { key: string; value: unknown; rowVersion: number }[],
  legacy: AiConfig | null,
): AiConfig {
  const saved = (key: string) => {
    const e = entries.find((x) => x.key === key);
    return e && e.rowVersion > 0 ? e : null;
  };
  const enabled = saved(KEYS.enabled)?.value ?? legacy?.enabled ?? false;
  // Owner ruling, 9 Dec 2026 (ACA-4070): academies do not choose the AI provider or model; the
  // platform does (`ai.provider.default`, `ai.provider.byCapability`, operators in Ops). A choice an
  // academy saved before is kept in the store but never read: every academy follows the platform.
  const provider = "default";
  const cap = saved(KEYS.cap);
  const notice = saved(KEYS.notice)?.value;
  const wording = saved(KEYS.videoWording)?.value;
  return {
    enabled: enabled === true,
    noticeAccepted: typeof notice === "string" && notice ? notice : null,
    // No former-table value: the video switch is new with the Settings Service (ACA-1422).
    videoOutsideUs: saved(KEYS.videoOutsideUs)?.value === true,
    videoWordingAccepted: typeof wording === "string" && wording ? wording : null,
    // No former-table value: quality modes are new with the Settings Service (ACA-1515).
    qualityMode: academyQualityMode(saved(KEYS.qualityMode)?.value),
    qualityModeLocked: saved(KEYS.qualityModeLocked)?.value === true,
    provider: (AI_PROVIDER_IDS as readonly unknown[]).includes(provider)
      ? (provider as string)
      : "default",
    monthlyCap: cap ? capFromSetting(cap.value) : (legacy?.monthlyCap ?? null),
  };
}

/** The academy's switches (`tenantId` = ten_…); `legacy` is its former `ai_settings` row, if any. */
export async function aiConfig(tenantId: string, legacy: AiConfig | null): Promise<AiConfig> {
  const { entries } = await settings.tenantValuesInternal({ tenantId, prefix: "ai." });
  return resolveAiConfig(entries, legacy);
}

/** Save the switches in the Settings Service as the member who saved them (`usr_…`). */
export async function saveAiConfig(tenantId: string, actor: string, c: AiConfig): Promise<void> {
  await settings.importLegacyOverrides({
    actor,
    rows: [
      { layer: "tenant", tenantId, key: KEYS.enabled, value: c.enabled },
      { layer: "tenant", tenantId, key: KEYS.provider, value: c.provider },
      { layer: "tenant", tenantId, key: KEYS.cap, value: capToSetting(c.monthlyCap) },
      ...(c.noticeAccepted
        ? [{ layer: "tenant" as const, tenantId, key: KEYS.notice, value: c.noticeAccepted }]
        : []),
    ],
  });
}

/**
 * Save the academy's match video AI switch outside the US as the member who saved it (`usr_…`),
 * with the words version accepted when it was turned on (`accepted`; null keeps what is stored).
 * Only PUT /ai/settings calls it, after checking the words.
 */
export async function saveVideoOutsideUs(
  tenantId: string,
  actor: string,
  on: boolean,
  accepted: string | null,
): Promise<void> {
  await settings.importLegacyOverrides({
    actor,
    rows: [
      { layer: "tenant", tenantId, key: KEYS.videoOutsideUs, value: on },
      ...(accepted
        ? [{ layer: "tenant" as const, tenantId, key: KEYS.videoWording, value: accepted }]
        : []),
    ],
  });
}

/**
 * Save the Assistant's quality mode choices as the member who saved them (`usr_…`, ACA-1515): the
 * default mode and / or the lock (null keeps what is stored). Only PUT /ai/quality-modes calls it,
 * after checking the flag, the permission and the values.
 */
export async function saveQualityModes(
  tenantId: string,
  actor: string,
  c: { mode: AssistantQualityMode | null; locked: boolean | null },
): Promise<void> {
  const rows = [
    ...(c.mode !== null
      ? [{ layer: "tenant" as const, tenantId, key: KEYS.qualityMode, value: c.mode }]
      : []),
    ...(c.locked !== null
      ? [{ layer: "tenant" as const, tenantId, key: KEYS.qualityModeLocked, value: c.locked }]
      : []),
  ];
  if (rows.length) await settings.importLegacyOverrides({ actor, rows });
}

/**
 * Internal, run by a human once after deploy: copy each academy's `ai_settings` row into the
 * Settings Service. Idempotent: a key already saved there is kept.
 */
export const moveAiToRegistry = api(
  { expose: false, method: "POST", path: "/internal/ai/settings/move" },
  async (): Promise<{ moved: number }> =>
    guard(async () => {
      const rows = await withGlobal(await getOrm(), (em) =>
        em.execute<
          { tenant_id: string; enabled: boolean; provider: string; monthly_cap: number | null }[]
        >(`SELECT tenant_id::text AS tenant_id, enabled, provider, monthly_cap FROM ai_settings`),
      );
      let moved = 0;
      for (const r of rows) {
        const tenantId = toPublicId("tenant", r.tenant_id);
        const { entries } = await settings.tenantValuesInternal({ tenantId, prefix: "ai." });
        const have = new Set(entries.filter((e) => e.rowVersion > 0).map((e) => e.key));
        const want = [
          [KEYS.enabled, r.enabled],
          [KEYS.provider, r.provider],
          [KEYS.cap, capToSetting(r.monthly_cap)],
        ] as const;
        const out = want
          .filter(([k]) => !have.has(k))
          .map(([key, value]) => ({ layer: "tenant" as const, tenantId, key, value }));
        if (out.length) {
          await settings.importLegacyOverrides({ rows: out, actor: "system:ai-settings-move" });
          moved++;
        }
      }
      return { moved };
    }),
);
