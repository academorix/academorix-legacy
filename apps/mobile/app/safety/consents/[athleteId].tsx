import { useConsentCenter, useSetConsent } from "@academorix/api/react";
import { CONSENT_CENTER_KINDS, type ConsentCenterKind, type Id } from "@academorix/domain";
import * as Haptics from "@/lib/haptics";
import { Stack, useLocalSearchParams } from "expo-router";
import { ListGroup, Switch } from "heroui-native";
import { EyeOff } from "lucide-react-native";
import { Alert, Text, View } from "react-native";

import { useToast } from "@/lib/toast";
import { Callout } from "@/components/safety/callout";
import { CardPhotoConsent } from "@/components/safety/card-photo-consent";
import { errorText, splitName } from "@/components/safety/labels";
import { Pill } from "@/components/ui/pill";
import { QueryState, Screen } from "@/components/ui/screen";
import { Section } from "@/components/ui/section";
import { Face } from "@/components/ui/staff-avatar";
import { dayLabel, shortDate, time } from "@/lib/format";
import { Empty } from "@/components/ui/empty";
import { CONSENT_KIND_KEYS } from "@/components/safety/domain-labels";
import { useI18n } from "@/lib/i18n";

/**
 * One toggle per consent kind (confirm + haptic on change) and the full decision history, each
 * entry with the wording version it was given against when one was recorded (AI, A9). With
 * `self=1` an adult athlete (18+) decides their own Academorix AI consent: only that row, in the
 * first person (the server allows an adult athlete the "ai" kind only, C9).
 */
export default function ConsentCenter() {
  const { t } = useI18n();
  const { athleteId, self } = useLocalSearchParams<{ athleteId: Id<"athlete">; self?: string }>();
  const asSelf = self === "1";
  const kinds: readonly ConsentCenterKind[] = asSelf ? ["ai"] : CONSENT_CENTER_KINDS;
  const q = useConsentCenter(athleteId);
  const set = useSetConsent();
  const { toast } = useToast();

  // `card`: asked from the card photo panel, which names the card in its own words. The same
  // `photo` consent is written either way (it also decides the blur in team photos), so the
  // withdraw text says both.
  const change = (kind: ConsentCenterKind, next: boolean, first: string, card = false) => {
    const label = t(CONSENT_KIND_KEYS[kind].labelKey).toLowerCase();
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    Alert.alert(
      card
        ? next
          ? t("mobile.cardPhoto.agreeTitle")
          : t("mobile.cardPhoto.withdrawTitle")
        : next
          ? t("mobile.safety.consents.allowTitle", { label })
          : t("mobile.safety.consents.turnOffTitle", { label }),
      asSelf
        ? t("mobile.safety.consents.followBodySelf")
        : card
          ? next
            ? `${t("mobile.cardPhoto.agreeBody", { first })} ${t("mobile.safety.consents.followBody", { first })}`
            : // No team-photo sentence here: nothing in the code blurs team photos on withdrawal (reviewed).
              t("mobile.cardPhoto.withdrawBody")
          : kind === "photo" && !next
            ? t("mobile.safety.consents.photoOffBody", { first })
            : t("mobile.safety.consents.followBody", { first }),
      [
        { text: t("mobile.safety.common.cancel"), style: "cancel" },
        {
          text: next
            ? card
              ? t("mobile.cardPhoto.agree")
              : t("mobile.safety.consents.allow")
            : card
              ? t("mobile.cardPhoto.withdraw")
              : t("mobile.safety.consents.turnOff"),
          style: next ? "default" : "destructive",
          onPress: () =>
            set.mutate(
              { athleteId, kind, granted: next },
              {
                onSuccess: () => {
                  void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                  toast.show({
                    variant: "success",
                    label: next
                      ? t("mobile.safety.consents.given")
                      : card
                        ? t("mobile.cardPhoto.withdrawn")
                        : t("mobile.safety.consents.turnedOff"),
                  });
                },
                onError: (e) => {
                  void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
                  toast.show({
                    variant: "danger",
                    label: t("mobile.safety.common.couldntSave"),
                    description: errorText(t, e),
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
      <Stack.Screen options={{ title: t("mobile.safety.consents.title") }} />
      <QueryState query={q}>
        {(d) => {
          const first = d.athleteName.split(" ")[0] ?? d.athleteName;
          return (
            <Screen onRefresh={() => q.refetch()}>
              <View className="flex-row items-center gap-3">
                <Face
                  kind="athlete"
                  size="lg"
                  face="initials"
                  {...splitName(d.athleteName)}
                  seed={athleteId}
                />
                <Text className="min-w-0 flex-1 font-body text-sm text-muted">
                  {asSelf
                    ? t("mobile.safety.consents.introSelf")
                    : t("mobile.safety.consents.intro", { first })}
                </Text>
              </View>

              {!asSelf ? (
                <CardPhotoConsent
                  first={first}
                  granted={d.current.photo.granted}
                  byName={d.current.photo.byName}
                  at={d.current.photo.at}
                  pending={set.isPending}
                  onAgree={() => change("photo", true, first, true)}
                  onWithdraw={() => change("photo", false, first, true)}
                />
              ) : null}

              {!asSelf && !d.current.photo.granted ? (
                <Callout
                  tone="info"
                  icon={EyeOff}
                  title={t("mobile.safety.consents.blurredTitle", { first })}
                >
                  {t("mobile.safety.consents.blurredBody", { first })}
                </Callout>
              ) : null}

              <ListGroup className="rounded-md">
                {kinds.map((k) => {
                  const v = d.current[k];
                  const meta = CONSENT_KIND_KEYS[k];
                  const metaLabel = t(meta.labelKey);
                  const metaDescription = t(
                    asSelf ? "mobile.safety.consentKind.ai.descriptionSelf" : meta.descriptionKey,
                  );
                  const state = v.granted
                    ? t("mobile.safety.common.on")
                    : t("mobile.safety.common.off");
                  return (
                    <ListGroup.Item
                      key={k}
                      testID={`consents.row.${k}`}
                      accessibilityRole="switch"
                      accessibilityLabel={t("mobile.safety.consents.rowLabel", {
                        label: metaLabel,
                        state,
                      })}
                      accessibilityHint={t("mobile.safety.consents.rowHint", {
                        description: metaDescription,
                      })}
                      accessibilityState={{ checked: v.granted, disabled: set.isPending }}
                      onPress={() => change(k, !v.granted, first)}
                    >
                      <ListGroup.ItemContent>
                        <ListGroup.ItemTitle className="font-body-semibold">
                          {metaLabel}
                        </ListGroup.ItemTitle>
                        <ListGroup.ItemDescription className="font-body">
                          {metaDescription}
                        </ListGroup.ItemDescription>
                        <Text className="pt-1 font-body text-xs text-muted">
                          {v.byName && v.at
                            ? t("mobile.safety.consents.stateBy", {
                                state,
                                name: v.byName,
                                date: shortDate(v.at),
                              })
                            : t("mobile.safety.consents.stateNotRecorded", { state })}
                        </Text>
                      </ListGroup.ItemContent>
                      <ListGroup.ItemSuffix>
                        <Switch
                          testID={`consents.switch.${k}`}
                          isSelected={v.granted}
                          isDisabled={set.isPending}
                          onSelectedChange={(next) => change(k, next, first)}
                          accessibilityLabel={metaLabel}
                        />
                      </ListGroup.ItemSuffix>
                    </ListGroup.Item>
                  );
                })}
              </ListGroup>

              <Section title={t("mobile.safety.common.history")}>
                {d.history.length ? (
                  <View className="overflow-hidden rounded-md border border-border bg-surface">
                    {d.history.map((h, i) => (
                      <View
                        key={h.id}
                        accessible
                        accessibilityLabel={t("mobile.safety.consents.historyLabel", {
                          label: t(CONSENT_KIND_KEYS[h.kind].labelKey),
                          granted: h.granted ? "yes" : "no",
                          name: h.byName,
                          day: dayLabel(h.at),
                          time: time(h.at),
                          hasNote: h.note ? "yes" : "no",
                          note: h.note ?? "",
                          hasVersion: h.textVersion ? "yes" : "no",
                          version: h.textVersion ?? "",
                        })}
                        className={`gap-1 px-4 py-3 ${i ? "border-t border-border" : ""}`}
                      >
                        <View className="flex-row items-center justify-between gap-2">
                          <Text className="font-body-semibold text-sm text-foreground">
                            {t(CONSENT_KIND_KEYS[h.kind].labelKey)}
                          </Text>
                          <Pill
                            rowHeight
                            label={
                              h.granted
                                ? t("mobile.safety.consents.allowed")
                                : t("mobile.safety.common.off")
                            }
                            tone={h.granted ? "success" : "neutral"}
                          />
                        </View>
                        <Text className="font-body text-xs text-muted">
                          {t("mobile.safety.consents.entryMeta", {
                            name: h.byName,
                            date: shortDate(h.at),
                            time: time(h.at),
                          })}
                        </Text>
                        {h.textVersion ? (
                          <Text className="font-body text-xs text-muted">
                            {t("mobile.safety.consents.textVersion", { version: h.textVersion })}
                          </Text>
                        ) : null}
                        {h.note ? (
                          <Text className="font-body text-sm text-foreground">“{h.note}”</Text>
                        ) : null}
                      </View>
                    ))}
                  </View>
                ) : (
                  <Empty
                    compact
                    calm
                    pictogram="report"
                    testID="consents.history.empty"
                    title={t("mobile.empty.decisions")}
                  />
                )}
              </Section>
            </Screen>
          );
        }}
      </QueryState>
    </>
  );
}
