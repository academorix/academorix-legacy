import { useGradings } from "@academorix/api/react";

import { Pictogram } from "@/components/brand/pictogram";
import { LinkCard } from "@/components/ui/link-card";
import { Pill } from "@/components/ui/pill";
import { useI18n } from "@/lib/i18n";
import { useRouteOn } from "@/lib/modules";

/** Gradings (row 2.34): not offered (nor fetched) where performance is off in this environment. */
export function CoachGradingsLink() {
  return useRouteOn("/development") ? <CoachGradingsLinkBody /> : null;
}

/** Coach Today: planned gradings for the coach's teams, with how many results are still to record. */
function CoachGradingsLinkBody() {
  const { t } = useI18n();
  const q = useGradings({ status: "planned" });
  const planned = q.data ?? [];
  if (planned.length === 0) return null;
  const toRecord = planned.reduce((n, s) => n + s.tally.pending, 0);
  return (
    <LinkCard
      testID="gradings.link"
      title={t("mobile.gradings.title")}
      description={t("mobile.gradings.linkNext", { title: planned[0]!.title })}
      accessibilityLabel={t("mobile.gradings.linkA11y", { count: planned.length })}
      href="/development/gradings"
      tile
      leading={<Pictogram name="class" size={24} color="muted" />}
      trailing={
        toRecord ? (
          <Pill label={t("mobile.gradings.toRecord", { count: toRecord })} tone="warning" />
        ) : null
      }
    />
  );
}
