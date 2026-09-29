import { isolate } from "@academorix/i18n";
import type { MedicalCard } from "@academorix/domain";
import { Phone } from "lucide-react-native";
import { Linking, Pressable, Text, View } from "react-native";

import { Icon } from "@/components/ui/icon";
import { Pill } from "@/components/ui/pill";
import { Card, Section } from "@/components/ui/section";
import { shortDate } from "@/lib/format";

import { ALLERGY_SEVERITY } from "./labels";

/** Read-only medical card: allergies first (with what to do), then conditions, medication, contacts. */
export function MedicalCardView({ card }: { card: MedicalCard }) {
  return (
    <View className="gap-6">
      <Section title="Allergies">
        {card.allergies.length ? (
          <View className="gap-2">
            {card.allergies.map((a, i) => {
              const sev = ALLERGY_SEVERITY[a.severity];
              const serious = a.severity === "severe" || a.severity === "anaphylaxis";
              return (
                <View
                  key={`${a.name}-${i}`}
                  accessible
                  accessibilityLabel={`Allergy: ${a.name}, ${sev.label}.${a.action ? ` What to do: ${a.action}` : ""}`}
                  className={`gap-1.5 rounded-md border p-4 ${serious ? "border-danger bg-danger-soft" : "border-border bg-surface"}`}
                >
                  <View className="flex-row items-center justify-between gap-2">
                    <Text className="font-body-bold text-base text-foreground">{a.name}</Text>
                    <Pill label={sev.label} tone={sev.tone} />
                  </View>
                  {a.action ? (
                    <Text className="font-body text-sm text-foreground">
                      <Text className="font-body-semibold">What to do: </Text>
                      {a.action}
                    </Text>
                  ) : null}
                </View>
              );
            })}
          </View>
        ) : (
          <Text className="px-1 font-body text-muted">No known allergies.</Text>
        )}
      </Section>

      <Section title="Conditions">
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
          <Text className="px-1 font-body text-muted">None recorded.</Text>
        )}
      </Section>

      <Section title="Medication">
        {card.medications.length ? (
          <Card className="gap-1.5">
            {card.medications.map((m, i) => (
              <Text key={`${m}-${i}`} className="font-body text-base text-foreground">
                • {m}
              </Text>
            ))}
          </Card>
        ) : (
          <Text className="px-1 font-body text-muted">None recorded.</Text>
        )}
      </Section>

      <Section title="Emergency contacts">
        <View className="overflow-hidden rounded-md border border-border bg-surface">
          {card.emergencyContacts.map((c, i) => (
            <Pressable
              key={`${c.phone}-${i}`}
              accessibilityRole="button"
              accessibilityLabel={`Call ${c.name}, ${c.relationship}, ${c.phone}`}
              onPress={() => void Linking.openURL(`tel:${c.phone.replace(/[^\d+]/g, "")}`)}
              className={`flex-row items-center gap-3 px-4 py-3 ${i ? "border-t border-border" : ""}`}
            >
              <View className="flex-1">
                <Text className="font-body-semibold text-base text-foreground">{c.name}</Text>
                <Text className="font-body text-sm text-muted">
                  {c.relationship} · {isolate(c.phone)}
                </Text>
              </View>
              <Icon as={Phone} size={18} color="link" />
            </Pressable>
          ))}
        </View>
      </Section>

      <View className="flex-row items-center justify-between px-1">
        <Text className="font-body text-sm text-muted">Blood type</Text>
        <Text className="font-body-semibold text-sm text-foreground">
          {card.bloodType ?? "Not recorded"}
        </Text>
      </View>
      <Text className="px-1 font-body text-xs text-muted">
        Last updated {shortDate(card.updatedAt)}
      </Text>
    </View>
  );
}
