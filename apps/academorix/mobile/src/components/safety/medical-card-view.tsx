import { isolate } from "@academorix/i18n";
import type { MedicalCard } from "@academorix/domain";
import { PressableFeedback } from "heroui-native";
import { EyeOff, Lock, Phone } from "lucide-react-native";
import type { ReactNode } from "react";
import { Linking, Text, View } from "react-native";

import { useI18n } from "@/src/components/i18n/i18n";
import { Icon } from "@/src/components/ui/icon";
import { Pill } from "@/src/components/ui/pill";
import { Section } from "@/src/components/ui/section";
import { shortDate } from "@/src/functions/format.function";

import { Callout } from "./callout";
import { ALLERGY_SEVERITY } from "./labels";
import { medicalCardParts } from "./medical-card-parts";

/**
 * Read-only medical card (board ShotMedicalCardPhone, care-canvas; ACA-3195): one grouped list
 * (allergies first, each with its severity chip and what to do, then conditions and medication),
 * then the emergency contacts with a round call button.
 *
 * `heldBack`: sharing is off, so only the emergency parts show (ACA-2107). A contact's number is
 * shown as the server sent it: `phoneMasked` for the on-duty coach (the button still dials
 * `phone`), the full number for guardians and medical staff; this view never masks or unmasks.
 * Footer: `notKept` (a read that is never cached on the phone) says so with a lock; otherwise
 * `updatedKnown` false means the card has no edit time of its own (the profile read carries only a
 * version), so the footer says when it was read, never "last updated".
 */
export function MedicalCardView({
  card,
  heldBack = false,
  updatedKnown = true,
  notKept = false,
}: {
  card: MedicalCard;
  heldBack?: boolean;
  updatedKnown?: boolean;
  notKept?: boolean;
}) {
  const { t } = useI18n();
  const parts = new Set<string>(medicalCardParts(heldBack));
  return (
    <View className="gap-6">
      <Section title={t("mobile.safety.common.medicalCard")}>
        <View className="overflow-hidden rounded-surface border border-border bg-surface">
          <Row label={t("mobile.safety.medicalCardView.allergies")} first>
            {card.allergies.length ? (
              card.allergies.map((a, i) => {
                const sev = ALLERGY_SEVERITY[a.severity];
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
                    className="gap-1"
                  >
                    <View className="flex-row flex-wrap items-center gap-2">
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
              })
            ) : (
              <Text className="font-body text-base text-muted">
                {t("mobile.safety.medicalCardView.noAllergies")}
              </Text>
            )}
          </Row>
          {parts.has("conditions") ? (
            <Row label={t("mobile.safety.medicalCardView.conditions")}>
              {card.conditions.length ? (
                card.conditions.map((c, i) => (
                  <View key={`${c.name}-${i}`} className="gap-0.5">
                    <Text className="font-body text-base text-foreground">{c.name}</Text>
                    {c.notes ? (
                      <Text className="font-body text-sm text-muted">{c.notes}</Text>
                    ) : null}
                  </View>
                ))
              ) : (
                <Text className="font-body text-base text-muted">
                  {t("mobile.safety.medicalCardView.noneRecorded")}
                </Text>
              )}
            </Row>
          ) : null}
          {parts.has("medication") ? (
            <Row label={t("mobile.safety.medicalCardView.medication")}>
              {card.medications.length ? (
                card.medications.map((m, i) => (
                  <Text key={`${m}-${i}`} className="font-body text-base text-foreground">
                    {m}
                  </Text>
                ))
              ) : (
                <Text className="font-body text-base text-muted">
                  {t("mobile.safety.medicalCardView.noneRecorded")}
                </Text>
              )}
            </Row>
          ) : null}
          {/* Blood type: a row of the list only when one is recorded (the board draws none). */}
          {parts.has("bloodType") && card.bloodType ? (
            <Row label={t("mobile.safety.medicalCardView.bloodType")}>
              <Text className="font-body text-base text-foreground">{card.bloodType}</Text>
            </Row>
          ) : null}
        </View>
      </Section>

      {parts.has("heldBack") ? (
        <Callout tone="info" icon={EyeOff} title={t("mobile.safety.medicalCardView.heldBackTitle")}>
          {t("mobile.safety.medicalCardView.heldBackBody")}
        </Callout>
      ) : null}

      <Section title={t("mobile.safety.medicalCardView.emergencyContacts")}>
        <View className="overflow-hidden rounded-surface border border-border bg-surface">
          {card.emergencyContacts.map((c, i) => (
            <View
              key={`${c.phone}-${i}`}
              className={`min-h-16 flex-row items-center gap-3 py-3 pe-3 ps-4 ${i ? "border-t border-border" : ""}`}
            >
              <View className="min-w-0 flex-1 gap-0.5">
                <Text className="font-body-semibold text-base text-foreground">
                  {c.name}, {c.relationship}
                </Text>
                <Text className="font-body text-sm text-muted">
                  {isolate(c.phoneMasked ?? c.phone)}
                </Text>
              </View>
              <PressableFeedback
                testID={`medical.contact.${i}`}
                accessibilityRole="button"
                accessibilityLabel={t("mobile.medicalCard.callA11y", {
                  name: c.name,
                  relationship: c.relationship,
                })}
                hitSlop={4}
                onPress={() => void Linking.openURL(`tel:${c.phone.replace(/[^\d+]/g, "")}`)}
                className="size-12 items-center justify-center overflow-hidden rounded-full bg-success-soft"
              >
                <PressableFeedback.Highlight />
                <Icon as={Phone} size={20} color="success-soft-foreground" />
              </PressableFeedback>
            </View>
          ))}
        </View>
      </Section>

      {notKept ? (
        <View className="flex-row items-center gap-2 px-1">
          <Icon as={Lock} size={14} color="muted" />
          <Text className="flex-1 font-body text-xs text-muted">
            {t("mobile.medicalCard.notKept")}
          </Text>
        </View>
      ) : (
        <Text className="px-1 font-body text-xs text-muted">
          {t(
            updatedKnown
              ? "mobile.safety.medicalCardView.lastUpdated"
              : "mobile.safety.medicalCardView.readOn",
            { date: shortDate(card.updatedAt) },
          )}
        </Text>
      )}
    </View>
  );
}

/** One row of the grouped list: the label at the start, its values after it. */
function Row({
  label,
  first = false,
  children,
}: {
  label: string;
  first?: boolean;
  children: ReactNode;
}) {
  return (
    <View className={`flex-row gap-3 px-4 py-3 ${first ? "" : "border-t border-border"}`}>
      <Text className="w-28 font-body text-base text-muted">{label}</Text>
      <View className="min-w-0 flex-1 gap-2">{children}</View>
    </View>
  );
}
