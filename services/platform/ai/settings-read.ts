import { toPublicId, withGlobal } from "@academorix/db";
import { AI_NOTICE_VERSION } from "@academorix/domain";
import { api } from "encore.dev/api";
import { settings } from "~encore/clients";

import { guard } from "../../lib/errors";
import { getOrm } from "./orm";
import { AI_PROVIDER_IDS, capFromSetting, capToSetting } from "./settings-definitions";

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
}

export const KEYS = {
  enabled: "ai.enabled",
  provider: "ai.provider",
  cap: "ai.monthlyCap",
  notice: "ai.noticeAccepted",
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
  // "default" = follow the platform (`ai.provider.default`); an explicit choice is kept as saved.
  const provider = saved(KEYS.provider)?.value ?? legacy?.provider ?? "default";
  const cap = saved(KEYS.cap);
  const notice = saved(KEYS.notice)?.value;
  return {
    enabled: enabled === true,
    noticeAccepted: typeof notice === "string" && notice ? notice : null,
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
