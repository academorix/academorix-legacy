import { isolate } from "@academorix/i18n";
import type { MedicalCard } from "@academorix/domain";
import { PressableFeedback } from "heroui-native";
import { EyeOff, Phone } from "lucide-react-native";
import { Linking, Text, View } from "react-native";

import { Icon } from "@/src/components/ui/icon";
import { Pill } from "@/src/components/ui/pill";
import { Card, Section } from "@/src/components/ui/section";
import { shortDate } from "@/src/functions/format.function";

import { Callout } from "./callout";
import { ALLERGY_SEVERITY } from "./labels";
import { medicalCardParts } from "./medical-card-parts";
import { useI18n } from "@/src/components/i18n/i18n";

/**
 * Read-only medical card: allergies first (with what to do), then conditions, medication, contacts.
 * `heldBack`: sharing is off, so only the emergency parts show (ACA-2107). `updatedKnown` false: the
 * card has no edit time of its own (the profile read carries only a version), so the footer says when
 * it was read, never "last updated".
 */
export function MedicalCardView({
  card,
  heldBack = false,
  updatedKnown = true,
}: {
  card: MedicalCard;
  heldBack?: boolean;
  updatedKnown?: boolean;
}) {
  const { t } = useI18n();
  const parts = new Set<string>(medicalCardParts(heldBack));
  return (
    <View className="gap-6">
      <Section title={t("mobile.safety.medicalCardView.allergies")}>
        {card.allergies.length ? (
          <View className="gap-2">
            {card.allergies.map((a, i) => {
              const sev = ALLERGY_SEVERITY[a.severity];
              const serious = a.severity === "severe" || a.severity === "anaphylaxis";
              return (
                <View
                  key={`${a.name}-${i}`}
                  accessible
                  accessibilityLabel={t("mobile.safety.medicalCardView.allergyA11y", {
                    name: a.name,
                    severity: t(sev.labelKey),
                    hasAction: a.action ? "yes" : "no",
                    action: a.action ?? "",
                  })}
                  className={`gap-1.5 rounded-md border p-4 ${serious ? "border-danger bg-danger-soft" : "border-border bg-surface"}`}
                >
                  <View className="flex-row items-center justify-between gap-2">
                    <Text className="font-body-bold text-base text-foreground">{a.name}</Text>
                    <Pill rowHeight label={t(sev.labelKey)} tone={sev.tone} />
                  </View>
                  {a.action ? (
                    <Text className="font-body text-sm text-foreground">
                      <Text className="font-body-semibold">
                        {t("mobile.safety.medicalCardView.whatToDo")}{" "}
                      </Text>
                      {a.action}
                    </Text>
                  ) : null}
                </View>
              );
            })}
          </View>
        ) : (
          <Text className="px-1 font-body text-muted">
            {t("mobile.safety.medicalCardView.noAllergies")}
          </Text>
        )}
      </Section>

      {parts.has("heldBack") ? (
        <Callout tone="info" icon={EyeOff} title={t("mobile.safety.medicalCardView.heldBackTitle")}>
          {t("mobile.safety.medicalCardView.heldBackBody")}
        </Callout>
      ) : null}

      {parts.has("conditions") ? (
        <Section title={t("mobile.safety.medicalCardView.conditions")}>
          {card.conditions.length ? (
            <Card className="gap-3">
              {card.conditions.map((c, i) => (
                <View key={`${c.name}-${i}`} className="gap-0.5">
                  <Text className="font-body-semibold text-base text-foreground">{c.name}</Text>
                  {c.notes ? <Text className="font-body text-sm text-muted">{c.notes}</Text> : null}
                </View>
              ))}
            </Card>
          ) : (
            <Text className="px-1 font-body text-muted">
              {t("mobile.safety.medicalCardView.noneRecorded")}
            </Text>
          )}
        </Section>
      ) : null}

      {parts.has("medication") ? (
        <Section title={t("mobile.safety.medicalCardView.medication")}>
          {card.medications.length ? (
            <Card className="gap-1.5">
              {card.medications.map((m, i) => (
                <Text key={`${m}-${i}`} className="font-body text-base text-foreground">
                  • {m}
                </Text>
              ))}
            </Card>
          ) : (
            <Text className="px-1 font-body text-muted">
              {t("mobile.safety.medicalCardView.noneRecorded")}
            </Text>
          )}
        </Section>
      ) : null}

      <Section title={t("mobile.safety.medicalCardView.emergencyContacts")}>
        <View className="overflow-hidden rounded-md border border-border bg-surface">
          {card.emergencyContacts.map((c, i) => (
            <PressableFeedback
              key={`${c.phone}-${i}`}
              testID={`medical.contact.${i}`}
              accessibilityRole="button"
              accessibilityLabel={t("mobile.safety.medicalCardView.callA11y", {
                name: c.name,
                relationship: c.relationship,
                phone: c.phone,
              })}
              onPress={() => void Linking.openURL(`tel:${c.phone.replace(/[^\d+]/g, "")}`)}
              className={`flex-row items-center gap-3 px-4 py-3 ${i ? "border-t border-border" : ""}`}
            >
              <PressableFeedback.Highlight />
              <View className="flex-1">
                <Text className="font-body-semibold text-base text-foreground">{c.name}</Text>
                <Text className="font-body text-sm text-muted">
                  {c.relationship} · {isolate(c.phone)}
                </Text>
              </View>
              <Icon as={Phone} size={18} color="link" />
            </PressableFeedback>
          ))}
        </View>
      </Section>

      {parts.has("bloodType") ? (
        <View className="flex-row items-center justify-between px-1">
          <Text className="font-body text-sm text-muted">
            {t("mobile.safety.medicalCardView.bloodType")}
          </Text>
          <Text className="font-body-semibold text-sm text-foreground">
            {card.bloodType ?? t("mobile.safety.medicalCardView.notRecorded")}
          </Text>
        </View>
      ) : null}
      <Text className="px-1 font-body text-xs text-muted">
        {t(
          updatedKnown
            ? "mobile.safety.medicalCardView.lastUpdated"
            : "mobile.safety.medicalCardView.readOn",
          { date: shortDate(card.updatedAt) },
        )}
      </Text>
    </View>
  );
}
