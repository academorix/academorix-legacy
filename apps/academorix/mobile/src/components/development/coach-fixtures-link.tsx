import { useFixtures } from "@academorix/api/react";

import { useNow } from "@/src/components/coach/use-now";
import { Pictogram } from "@/src/components/brand/pictogram";
import { LinkCard } from "@/src/components/ui/link-card";
import { Pill } from "@/src/components/ui/pill";
import { useI18n } from "@/src/components/i18n/i18n";
import { useRouteOn } from "@/src/functions/modules.function";

/** Competition: not offered (nor fetched) where its module is off in this environment. */
export function CoachFixturesLink() {
  return useRouteOn("/competition") ? <CoachFixturesLinkBody /> : null;
}

/** Coach Today: a link into fixtures & results, flagging started fixtures still to score. */
function CoachFixturesLinkBody() {
  const { t } = useI18n();
  const q = useFixtures({ when: "upcoming" });
  const now = useNow(60_000);
  const fixtures = q.data ?? [];
  if (fixtures.length === 0) return null;
  const due = fixtures.filter(
    (f) => f.canEnterResult && Date.parse(f.startsAt) < now.getTime(),
  ).length;
  const next = fixtures[0]!;
  const match = next.away
    ? t("mobile.development.fixtures.versus", { home: next.home.name, away: next.away.name })
    : next.competitionName;
  return (
    <LinkCard
      testID="fixtures.link"
      title={t("mobile.development.fixtures.title")}
      description={t("mobile.development.fixturesLink.next", { match })}
      accessibilityLabel={
        due
          ? t("mobile.development.fixturesLink.a11yDue", { count: due })
          : t("mobile.development.fixtures.a11y")
      }
      href="/competition"
      tile
      leading={<Pictogram name="report" size={24} color="muted" />}
      trailing={
        due ? (
          <Pill
            label={t("mobile.development.fixturesLink.toEnter", { count: due })}
            tone="warning"
          />
        ) : null
      }
    />
  );
}
