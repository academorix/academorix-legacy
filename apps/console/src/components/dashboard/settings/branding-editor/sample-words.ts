import { useTenantContext } from "@academorix/api/react";
import { sport, terminology, type SportKey, type TenantSport } from "@academorix/domain";

import { useI18n } from "@/components/i18n/i18n";

/*
 * The words the samples use, from the academy's own sport (never a hard-coded one): the first
 * enabled sport of the academy, else the generic one. `terminology(key, overlay)` also honours the
 * academy's own wording for "training", "venue" and "squad".
 */
export interface SampleWords {
  /** "Training" / "Swim session" / "Practice" … */
  training: string;
  /** "Pitch" / "Pool" / "Court" … */
  venue: string;
  /** The sample group, such as "U12 Squad". */
  team: string;
  /** The page title in the samples, such as "Today's Training". */
  sessions: string;
  /** "4:30 PM · Pitch". */
  time: string;
}

/** Pure: the sport words for an academy's sport overlay. */
export function sampleSport(overlay: readonly TenantSport[] | undefined) {
  const key: SportKey = overlay?.find((s) => s.enabled)?.sportKey ?? sport(null).key;
  const w = terminology(key, overlay);
  return { training: w.training, venue: w.venue, squad: w.squad };
}

export function useSampleWords(): SampleWords {
  const { t } = useI18n();
  const overlay = useTenantContext().data?.tenant.sports;
  const w = sampleSport(overlay);
  return {
    training: w.training,
    venue: w.venue,
    team: t("theming.branding.preview.group", { squad: w.squad }),
    sessions: t("theming.branding.preview.sessionsToday", { training: w.training }),
    time: t("theming.branding.preview.timeAt", { venue: w.venue }),
  };
}
