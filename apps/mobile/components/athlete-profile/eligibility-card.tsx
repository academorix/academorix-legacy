import type { AthleteEligibility } from "@academorix/api";
import { Check, CircleAlert, Clock } from "lucide-react-native";
import { Fragment } from "react";
import { Text, View } from "react-native";

import { Icon } from "@/components/ui/icon";
import { Pill } from "@/components/ui/pill";
import { Card, Section } from "@/components/ui/section";
import { useI18n } from "@/lib/i18n";
import { serverText } from "@/lib/server-text";

import { eligibilityPills } from "./labels";

const CHECK_ICON = { pass: Check, warn: Clock, fail: CircleAlert } as const;
const CHECK_COLOR = {
  pass: "success-soft-foreground",
  warn: "warning-soft-foreground",
  fail: "danger-soft-foreground",
} as const;
const CHECK_WORD = {
  pass: "mobile.labels.check.pass",
  warn: "mobile.labels.check.warn",
  fail: "mobile.athleteProfile.eligibility.blocking",
} as const;

/**
 * Eligibility per placement (§12.1): age cut-off, documents, medical clearance. The server
 * computes it; this only presents it — status as icon + word, never colour alone.
 */
export function EligibilityCard({ eligibility }: { eligibility: AthleteEligibility }) {
  const { t } = useI18n();
  if (eligibility.placements.length === 0) return null;
  return (
    <Section title={t("mobile.athleteProfile.eligibility.title")} pictogram="attendance">
      <Card className="gap-4">
        {eligibility.placements.map((p, i) => {
          return (
            <Fragment key={p.enrollmentId}>
              {i > 0 ? <View className="h-px bg-border" /> : null}
              <View className="gap-3">
                <View className="flex-row items-center justify-between gap-3">
                  <View className="flex-1">
                    <Text className="font-body-semibold text-base text-foreground">
                      {p.team.name}
                    </Text>
                    <Text className="font-body text-xs text-muted">{p.seasonName}</Text>
                  </View>
                  <View className="flex-row flex-wrap justify-end gap-1.5">
                    {eligibilityPills(p.result.status).map((s) => (
                      <Pill key={s.labelKey} label={t(s.labelKey)} tone={s.tone} />
                    ))}
                  </View>
                </View>
                {p.result.checks.map((c) => (
                  <View
                    key={c.key}
                    accessible
                    accessibilityLabel={t("mobile.athleteProfile.eligibility.checkLabel", {
                      label: serverText(c.label),
                      state: t(CHECK_WORD[c.state]),
                      detail: serverText(c.detail),
                    })}
                    className="flex-row items-start gap-2.5"
                  >
                    <View className="pt-0.5">
                      <Icon as={CHECK_ICON[c.state]} size={16} color={CHECK_COLOR[c.state]} />
                    </View>
                    <View className="flex-1">
                      <Text className="font-body-semibold text-sm text-foreground">
                        {serverText(c.label)} ·{" "}
                        <Text className="font-body text-muted">{t(CHECK_WORD[c.state])}</Text>
                      </Text>
                      <Text className="font-body text-xs text-muted">{serverText(c.detail)}</Text>
                    </View>
                  </View>
                ))}
              </View>
            </Fragment>
          );
        })}
        {eligibility.medicalClearance === "unknown" ? (
          <Text className="font-body text-xs text-muted">
            {t("mobile.athleteProfile.eligibility.medicalNote")}
          </Text>
        ) : null}
      </Card>
    </Section>
  );
}

/** Compact header badges: eligibility + document alerts, for the coach's read-only view. */
export function EligibilityBadges({
  eligibility,
  alerts,
}: {
  eligibility: AthleteEligibility;
  alerts: { expiring: number; expired: number };
}) {
  const { t } = useI18n();
  const pills = eligibility.status ? eligibilityPills(eligibility.status) : [];
  return (
    <>
      {pills.map((s) => (
        <Pill key={s.labelKey} label={t(s.labelKey)} tone={s.tone} />
      ))}
      {alerts.expired ? (
        <Pill
          label={t("mobile.athleteProfile.eligibility.documentsExpired", { count: alerts.expired })}
          tone="danger"
        />
      ) : null}
      {alerts.expiring ? (
        <Pill
          label={t("mobile.athleteProfile.eligibility.expiring", { count: alerts.expiring })}
          tone="warning"
        />
      ) : null}
    </>
  );
}
