import { useConsentCenter, useSetConsent } from "@academorix/api/react";
import {
  CONSENT_CENTER_KINDS,
  CONSENT_CENTER_LABELS,
  type ConsentCenterKind,
  type Id,
} from "@academorix/domain";
import * as Haptics from "expo-haptics";
import { Stack, useLocalSearchParams } from "expo-router";
import { ListGroup, Switch, useToast } from "heroui-native";
import { EyeOff } from "lucide-react-native";
import { Alert, Text, View } from "react-native";

import { Callout } from "@/components/safety/callout";
import { errorText } from "@/components/safety/labels";
import { Pill } from "@/components/ui/pill";
import { QueryState, Screen } from "@/components/ui/screen";
import { Section } from "@/components/ui/section";
import { dayLabel, shortDate, time } from "@/lib/format";
import { Empty } from "@/components/ui/empty";
import { useI18n } from "@/lib/i18n";

/** One toggle per consent kind (confirm + haptic on change) and the full decision history. */
export default function ConsentCenter() {
  const { t } = useI18n();
  const { athleteId } = useLocalSearchParams<{ athleteId: Id<"athlete"> }>();
  const q = useConsentCenter(athleteId);
  const set = useSetConsent();
  const { toast } = useToast();

  const change = (kind: ConsentCenterKind, next: boolean, first: string) => {
    const label = CONSENT_CENTER_LABELS[kind].label.toLowerCase();
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    Alert.alert(
      next ? `Allow ${label}?` : `Turn off ${label}?`,
      kind === "photo" && !next
        ? `${first} will be blurred in team photos from now on. Other guardians see the change.`
        : `The academy follows this for ${first} from now on. Other guardians see the change.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: next ? "Allow" : "Turn off",
          style: next ? "default" : "destructive",
          onPress: () =>
            set.mutate(
              { athleteId, kind, granted: next },
              {
                onSuccess: () => {
                  void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                  toast.show({
                    variant: "success",
                    label: next ? "Consent given" : "Consent turned off",
                  });
                },
                onError: (e) => {
                  void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
                  toast.show({
                    variant: "danger",
                    label: "Couldn't save",
                    description: errorText(e),
                  });
                },
              },
            ),
        },
      ],
    );
  };

  return (
    <>
      <Stack.Screen options={{ title: "Consents" }} />
      <QueryState query={q}>
        {(d) => {
          const first = d.athleteName.split(" ")[0] ?? d.athleteName;
          return (
            <Screen onRefresh={() => q.refetch()}>
              <Text className="px-1 font-body text-sm text-muted">
                What the academy may do with {first}'s image and data. Every change is recorded with
                who and when.
              </Text>

              {!d.current.photo.granted ? (
                <Callout tone="info" icon={EyeOff} title={`${first} is blurred in team media`}>
                  Photo consent is off, so the academy blurs {first}'s face in team photos shared
                  with families.
                </Callout>
              ) : null}

              <ListGroup className="rounded-md">
                {CONSENT_CENTER_KINDS.map((k) => {
                  const v = d.current[k];
                  const meta = CONSENT_CENTER_LABELS[k];
                  const state = v.granted ? "On" : "Off";
                  return (
                    <ListGroup.Item
                      key={k}
                      accessibilityRole="switch"
                      accessibilityLabel={`${meta.label}: ${state}`}
                      accessibilityHint={`${meta.description} Double-tap to change.`}
                      accessibilityState={{ checked: v.granted, disabled: set.isPending }}
                      onPress={() => change(k, !v.granted, first)}
                    >
                      <ListGroup.ItemContent>
                        <ListGroup.ItemTitle className="font-body-semibold">
                          {meta.label}
                        </ListGroup.ItemTitle>
                        <ListGroup.ItemDescription className="font-body">
                          {meta.description}
                        </ListGroup.ItemDescription>
                        <Text className="pt-1 font-body text-xs text-muted">
                          {state}
                          {v.byName && v.at
                            ? ` · ${v.byName}, ${shortDate(v.at)}`
                            : " · not recorded yet"}
                        </Text>
                      </ListGroup.ItemContent>
                      <ListGroup.ItemSuffix>
                        <Switch
                          isSelected={v.granted}
                          isDisabled={set.isPending}
                          onSelectedChange={(next) => change(k, next, first)}
                          accessibilityLabel={meta.label}
                        />
                      </ListGroup.ItemSuffix>
                    </ListGroup.Item>
                  );
                })}
              </ListGroup>

              <Section title="History">
                {d.history.length ? (
                  <View className="overflow-hidden rounded-md border border-border bg-surface">
                    {d.history.map((h, i) => (
                      <View
                        key={h.id}
                        accessible
                        accessibilityLabel={`${CONSENT_CENTER_LABELS[h.kind].label} ${h.granted ? "allowed" : "turned off"} by ${h.byName}, ${dayLabel(h.at)} ${time(h.at)}${h.note ? `. ${h.note}` : ""}`}
                        className={`gap-1 px-4 py-3 ${i ? "border-t border-border" : ""}`}
                      >
                        <View className="flex-row items-center justify-between gap-2">
                          <Text className="font-body-semibold text-sm text-foreground">
                            {CONSENT_CENTER_LABELS[h.kind].label}
                          </Text>
                          <Pill
                            label={h.granted ? "Allowed" : "Off"}
                            tone={h.granted ? "success" : "neutral"}
                          />
                        </View>
                        <Text className="font-body text-xs text-muted">
                          {h.byName} · {shortDate(h.at)} {time(h.at)}
                        </Text>
                        {h.note ? (
                          <Text className="font-body text-sm text-foreground">“{h.note}”</Text>
                        ) : null}
                      </View>
                    ))}
                  </View>
                ) : (
                  <Empty compact pictogram="report" title={t("mobile.empty.decisions")} />
                )}
              </Section>
            </Screen>
          );
        }}
      </QueryState>
    </>
  );
}
