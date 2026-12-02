import { useFamilySafety } from "@academorix/api/react";
import { router } from "expo-router";
import { ShieldCheck } from "lucide-react-native";
import { View } from "react-native";

import { Pill } from "@/src/components/ui/pill";
import { Section } from "@/src/components/ui/section";
import { useT } from "@/src/components/i18n/i18n";

import { Callout } from "./callout";
import { SESSION_STAGE_KEYS } from "./domain-labels";
import { LinkRow, RowGroup } from "./link-row";

/**
 * The Safety entry on the family home: an open-emergency banner, then one row per child with
 * where they are right now. Opens the Safety hub. Renders nothing until loaded.
 */
export function FamilySafetyEntry() {
  const t = useT();
  const q = useFamilySafety();
  const d = q.data;
  if (!d || d.children.length === 0) return null;
  const open = () => router.push("/safety");
  return (
    <Section
      title={t("mobile.header.safety")}
      action={t("mobile.safety.familyEntry.open")}
      onAction={open}
    >
      <View className="gap-3">
        {d.openAlerts > 0 ? (
          <Callout
            tone="danger"
            role="alert"
            title={t("mobile.safety.familyEntry.alertTitle", { count: d.openAlerts })}
            onPress={() => router.push("/safety/alerts")}
            accessibilityHint={t("mobile.safety.familyEntry.alertHint")}
          >
            {t("mobile.safety.familyEntry.alertBody")}
          </Callout>
        ) : null}
        <RowGroup>
          {d.children.map((c, i) => {
            const tr = c.tracker;
            const first = c.name.split(" ")[0] ?? c.name;
            const where = !tr.session
              ? t("mobile.safety.familyEntry.noSession")
              : tr.pickedUpBy
                ? t("mobile.safety.familyEntry.pickedUpBy", { name: tr.pickedUpBy })
                : tr.stage
                  ? t("mobile.safety.familyEntry.stageAt", {
                      stage: t(SESSION_STAGE_KEYS[tr.stage]),
                      title: tr.session.title,
                    })
                  : t("mobile.safety.familyEntry.laterToday", { title: tr.session.title });
            return (
              <LinkRow
                key={c.athleteId}
                testID="home.safety.open"
                first={i === 0}
                icon={ShieldCheck}
                title={first}
                detail={where}
                trailing={
                  c.incidentsAwaitingSignOff ? (
                    <Pill label={t("mobile.safety.common.signOff")} tone="warning" />
                  ) : c.liveCodes ? (
                    <Pill
                      label={t("mobile.safety.familyEntry.codes", { count: c.liveCodes })}
                      tone="success"
                    />
                  ) : null
                }
                onPress={open}
                accessibilityLabel={t("mobile.safety.familyEntry.rowA11y", {
                  name: first,
                  where,
                  signOff: c.incidentsAwaitingSignOff ? "yes" : "no",
                })}
              />
            );
          })}
        </RowGroup>
      </View>
    </Section>
  );
}
