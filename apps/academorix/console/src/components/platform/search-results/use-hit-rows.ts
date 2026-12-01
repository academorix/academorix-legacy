import type { SearchHit } from "@academorix/api";
import { useCallback } from "react";

import { formatDateTime } from "@/components/dashboard/format";
import { useStaffLabels } from "@/components/dashboard/staff/staff-labels";
import { useT } from "@/components/i18n/i18n";

/** The second line of a found row (a status, a role title, a date), in the person's words. */
export function useHitSubtitle(): (h: SearchHit) => string | undefined {
  const t = useT();
  const staffLabels = useStaffLabels();
  return useCallback(
    (h) => {
      if (!h.subtitle) return undefined;
      switch (h.kind) {
        case "athlete":
          return t.dynamic(`console.athletes.status.${h.subtitle}`, h.subtitle);
        case "staff":
          return staffLabels.title(h.subtitle);
        case "session":
          return formatDateTime(h.subtitle);
        case "lead":
          return t.dynamic(`console.enrollment.domain.leadStage.${h.subtitle}`, h.subtitle);
        default:
          return h.subtitle;
      }
    },
    [t, staffLabels],
  );
}
