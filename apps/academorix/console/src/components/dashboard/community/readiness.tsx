import type { CommunityReadinessGap } from "@academorix/api";
import { useCommunityReadiness } from "@academorix/api/react";
import { Link } from "react-router";

import { EligibilityChip } from "@/components/platform";
import { useT } from "@/components/i18n/i18n";

import { SettingsCard } from "../settings/kit";

/*
 * The community's release gate on the settings page (PR 874): a moderation contact and someone on
 * the safeguarding lead rota. Shown whether or not the community is switched on, so an owner can
 * prepare before the operator turns it on — the server refuses to switch it on until both exist,
 * and turns the community read-only if either goes later. The server's answer, never recomputed.
 */

// The contact is a framework setting on this page: its field's id is `setting-<key>`, which
// `FrameworkCards` scrolls to and focuses.
const WHERE: Record<CommunityReadinessGap, string> = {
  moderationContact: "/settings/privacy#setting-community.moderationContact",
  safeguardingLead: "/settings/safeguarding",
};

export function CommunityReadinessCard() {
  const t = useT();
  const q = useCommunityReadiness();
  // Someone who can't see it (no settings or moderation rights) sees nothing here.
  if (!q.data) return null;
  const missing = new Set(q.data.missing);
  const rows: CommunityReadinessGap[] = ["moderationContact", "safeguardingLead"];
  return (
    <SettingsCard
      title={t("console.community.readiness.title")}
      helper={
        q.data.ready
          ? t("console.community.readiness.ready")
          : t("console.community.readiness.notReady")
      }
    >
      <ul className="divide-y divide-separator" aria-label={t("console.community.readiness.title")}>
        {rows.map((gap) => {
          const ok = !missing.has(gap);
          return (
            <li key={gap} className="flex items-center gap-3 px-4 py-3 sm:px-5">
              <span className="min-w-0 flex-1">
                <span className="type-body block">{t(`console.community.readiness.${gap}`)}</span>
                {!ok ? (
                  <Link className="type-small text-link underline" to={WHERE[gap]}>
                    {t(`console.community.readiness.${gap}.fix`)}
                  </Link>
                ) : null}
              </span>
              <EligibilityChip
                label={
                  ok
                    ? t("console.community.readiness.done")
                    : t("console.community.readiness.missing")
                }
                status={ok ? "eligible" : "ineligible"}
              />
            </li>
          );
        })}
      </ul>
    </SettingsCard>
  );
}
