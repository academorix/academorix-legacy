import type { AthleteEligibility } from "@academorix/api";
import { Check, CircleAlert, Clock } from "lucide-react-native";
import { Fragment } from "react";
import { Text, View } from "react-native";

import { Icon } from "@/components/ui/icon";
import { Pill } from "@/components/ui/pill";
import { Card, Section } from "@/components/ui/section";

import { ELIGIBILITY } from "./labels";

const CHECK_ICON = { pass: Check, warn: Clock, fail: CircleAlert } as const;
const CHECK_COLOR = {
  pass: "success-soft-foreground",
  warn: "warning-soft-foreground",
  fail: "danger-soft-foreground",
} as const;
const CHECK_WORD = { pass: "OK", warn: "Check", fail: "Blocking" } as const;

/**
 * Eligibility per placement (§12.1): age cut-off, documents, medical clearance. The server
 * computes it; this only presents it — status as icon + word, never colour alone.
 */
export function EligibilityCard({ eligibility }: { eligibility: AthleteEligibility }) {
  if (eligibility.placements.length === 0) return null;
  return (
    <Section title="Eligibility" pictogram="attendance">
      <Card className="gap-4">
        {eligibility.placements.map((p, i) => {
          const s = ELIGIBILITY[p.result.status];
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
                  <Pill label={s.label} tone={s.tone} />
                </View>
                {p.result.checks.map((c) => (
                  <View
                    key={c.key}
                    accessible
                    accessibilityLabel={`${c.label}: ${CHECK_WORD[c.state]}. ${c.detail}`}
                    className="flex-row items-start gap-2.5"
                  >
                    <View className="pt-0.5">
                      <Icon as={CHECK_ICON[c.state]} size={16} color={CHECK_COLOR[c.state]} />
                    </View>
                    <View className="flex-1">
                      <Text className="font-body-semibold text-sm text-foreground">
                        {c.label} ·{" "}
                        <Text className="font-body text-muted">{CHECK_WORD[c.state]}</Text>
                      </Text>
                      <Text className="font-body text-xs text-muted">{c.detail}</Text>
                    </View>
                  </View>
                ))}
              </View>
            </Fragment>
          );
        })}
        {eligibility.medicalClearance === "unknown" ? (
          <Text className="font-body text-xs text-muted">
            Medical clearance is recorded by the academy's medical team.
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
  const s = eligibility.status ? ELIGIBILITY[eligibility.status] : null;
  return (
    <>
      {s ? <Pill label={s.label} tone={s.tone} /> : null}
      {alerts.expired ? (
        <Pill
          label={`${alerts.expired} document${alerts.expired > 1 ? "s" : ""} expired`}
          tone="danger"
        />
      ) : null}
      {alerts.expiring ? <Pill label={`${alerts.expiring} expiring`} tone="warning" /> : null}
    </>
  );
}
