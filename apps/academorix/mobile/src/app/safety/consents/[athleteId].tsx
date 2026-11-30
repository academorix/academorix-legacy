import { useRef } from "react";
import { useConsentCenter, useSetConsent } from "@academorix/api/react";
import { stableErrorCode } from "@academorix/api";
import { consentTextVersion, type Id } from "@academorix/domain";
import * as Haptics from "@/src/functions/haptics.function";
import { Stack, useLocalSearchParams } from "expo-router";
import { ListGroup } from "heroui-native";
import { EyeOff, RefreshCw } from "lucide-react-native";
import { Alert, Text, View } from "react-native";

import { useToast } from "@/src/functions/toast.function";
import { Callout } from "@/src/components/safety/callout";
import { FamilyConsentChildNotice } from "@/src/components/family-consent/child-consent-notice";
import { CardPhotoConsent } from "@/src/components/safety/card-photo-consent";
import { toastFailure } from "@/src/components/commerce/feedback";
import { splitName } from "@/src/components/safety/labels";
import { Pill } from "@/src/components/ui/pill";
import { QueryState, Screen } from "@/src/components/ui/screen";
import { Section } from "@/src/components/ui/section";
import { Face } from "@/src/components/ui/staff-avatar";
import { dayLabel, shortDate, time } from "@/src/functions/format.function";
import { Empty } from "@/src/components/ui/empty";
import { SwitchRow } from "@/src/components/ui/switch-row";
import {
  CONSENT_KIND_KEYS,
  consentWords,
  phoneConsentKinds,
  type PhoneConsentKind,
} from "@/src/components/safety/domain-labels";
import { useI18n } from "@/src/components/i18n/i18n";

/**
 * One toggle per consent kind (confirm + haptic on change) and the full decision history, each
 * entry with the wording version it was given against when one was recorded (AI, A9). With
 * `self=1` an adult athlete (18+) decides their own Academorix AI consent: only that row, in the
 * first person (the server allows an adult athlete the "ai" kind only, C9). Only the kinds the
 * server lists in `visibleKinds` are shown (D3: the academy's features that are on); a hidden
 * kind keeps its stored answer.
 *
 * ACA-2125: a yes given to an older wording (ai, video_analysis, skills_challenges) comes back as
 * `askAgain` from the server. That row shows off with "answer again", and a callout asks for it:
 * the feature is paused until the person answers again. Nothing was deleted; the old decision
 * stays in the history.
 */
export default function ConsentCenter() {
  const { t } = useI18n();
  const { athleteId, self } = useLocalSearchParams<{ athleteId: Id<"athlete">; self?: string }>();
  const asSelf = self === "1";
  const q = useConsentCenter(athleteId);
  const set = useSetConsent();
  const { toast } = useToast();

  // `photo`: the Photos consent is asked in one sentence, the owner's words in `mobile.cardPhoto.agreeBody` / `withdrawBody`. So the dialog reads those same
  // words and the same titles and buttons wherever the Photos decision is asked: the card photo panel
  // and the generic Photos row alike (MV4). No text here promises a blur or any other treatment of
  // team photos: nothing in the app does that. Other kinds keep their own generic words.
  // One confirmation at a time: the panel's button and a row's switch cannot both open an alert,
  // because the write only starts once the alert is confirmed (so `set.isPending` is too late).
  const asking = useRef(false);
  const change = (kind: PhoneConsentKind, next: boolean, first: string) => {
    if (asking.current) return;
    asking.current = true;
    const label = t(CONSENT_KIND_KEYS[kind].labelKey).toLowerCase();
    const photo = kind === "photo";
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    Alert.alert(
      photo
        ? next
          ? t("mobile.cardPhoto.agreeTitle")
          : t("mobile.cardPhoto.withdrawTitle")
        : next
          ? t("mobile.safety.consents.allowTitle", { label })
          : t("mobile.safety.consents.turnOffTitle", { label }),
      asSelf
        ? t("mobile.safety.consents.followBodySelf")
        : photo
          ? next
            ? `${t("mobile.cardPhoto.agreeBody", { first })} ${t("mobile.safety.consents.followBody", { first })}`
            : // No blur promise here: only what is true today (the owner's words, 18 Nov).
              t("mobile.cardPhoto.withdrawBody", { first })
          : t("mobile.safety.consents.followBody", { first }),
      [
        {
          text: t("mobile.safety.common.cancel"),
          style: "cancel",
          onPress: () => {
            asking.current = false;
          },
        },
        {
          text: next
            ? photo
              ? t("mobile.cardPhoto.agree")
              : t("mobile.safety.consents.allow")
            : photo
              ? t("mobile.cardPhoto.withdraw")
              : t("mobile.safety.consents.turnOff"),
          style: next ? "default" : "destructive",
          onPress: () => {
            asking.current = false;
            set.mutate(
              // The wording version this build shows: a yes to words the server has since
              // changed is refused, never stamped with the newer version unseen (row 7.8).
              { athleteId, kind, granted: next, shownTextVersion: consentTextVersion(kind) },
              {
                onSuccess: () => {
                  void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                  toast.show({
                    variant: "success",
                    label: next
                      ? t("mobile.safety.consents.given")
                      : photo
                        ? t("mobile.cardPhoto.withdrawn")
                        : t("mobile.safety.consents.turnedOff"),
                  });
                },
                onError: (e) => {
                  // The wording moved on: reload what the server holds now.
                  if (stableErrorCode(e) === "safety_consent_wording_changed") void q.refetch();
                  toastFailure(toast, t("mobile.safety.common.couldntSave"), e);
                },
              },
            );
          },
        },
      ],
      {
        // Android: a tap outside closes the alert without either button.
        onDismiss: () => {
          asking.current = false;
        },
      },
    );
  };

  return (
    <>
      <Stack.Screen options={{ title: t("mobile.safety.consents.title") }} />
      <QueryState query={q} title={t("mobile.queryState.title.consents")}>
        {(d) => {
          const first = d.athleteName.split(" ")[0] ?? d.athleteName;
          // D3: only the kinds the server lists as asked by this academy, narrowed to those the
          // phone has words for; an adult athlete sees the "ai" row only (C9).
          const shown = phoneConsentKinds(d.visibleKinds);
          const kinds: readonly PhoneConsentKind[] = asSelf
            ? shown.filter((k) => k === "ai")
            : shown;
          return (
            <Screen onRefresh={() => q.refetch()}>
              <View className="flex-row items-center gap-3">
                <Face kind="athlete" size="lg" {...splitName(d.athleteName)} seed={athleteId} />
                <Text className="min-w-0 flex-1 font-body text-sm text-muted">
                  {asSelf
                    ? t("mobile.safety.consents.introSelf")
                    : t("mobile.safety.consents.intro", { first })}
                </Text>
              </View>

              {/* First-use family consent (owner decision 27 Nov 2026): AI, video and wearables
                  also wait for it; the server says whether it stands for this child. */}
              {!asSelf ? <FamilyConsentChildNotice athleteId={athleteId} /> : null}

              {!asSelf ? (
                <CardPhotoConsent
                  first={first}
                  // A yes to older words counts as no until answered again (ACA-2125), as in the rows.
                  granted={d.current.photo.granted && !d.current.photo.askAgain}
                  byName={d.current.photo.byName}
                  at={d.current.photo.at}
                  pending={set.isPending}
                  onAgree={() => change("photo", true, first)}
                  onWithdraw={() => change("photo", false, first)}
                />
              ) : null}

              {kinds.some((k) => d.current[k].askAgain) ? (
                <Callout
                  tone="warning"
                  icon={RefreshCw}
                  title={t("mobile.safety.consents.askAgainTitle")}
                >
                  {asSelf
                    ? t("mobile.safety.consents.askAgainBodySelf")
                    : t("mobile.safety.consents.askAgainBody", { first })}
                </Callout>
              ) : null}

              {!asSelf && !(d.current.photo.granted && !d.current.photo.askAgain) ? (
                <Callout
                  tone="info"
                  icon={EyeOff}
                  title={t("mobile.safety.consents.blurredTitle", { first })}
                >
                  {t("mobile.safety.consents.blurredBody", { first })}
                </Callout>
              ) : null}

              {kinds.length ? (
                <ListGroup className="rounded-md">
                  {kinds.map((k) => {
                    const v = d.current[k];
                    const meta = CONSENT_KIND_KEYS[k];
                    const metaLabel = t(meta.labelKey);
                    const metaDescription = t(
                      asSelf ? "mobile.safety.consentKind.ai.descriptionSelf" : meta.descriptionKey,
                    );
                    // A yes to older words counts as off until answered again (the server's answer).
                    const on = v.granted && !v.askAgain;
                    const state = on ? t("mobile.safety.common.on") : t("mobile.safety.common.off");
                    return (
                      <SwitchRow
                        key={k}
                        testID={`consents.row.${k}`}
                        switchTestID={`consents.switch.${k}`}
                        title={metaLabel}
                        description={metaDescription}
                        selected={on}
                        disabled={set.isPending}
                        blockRow={set.isPending}
                        onRowPress={() => change(k, !on, first)}
                        onSelectedChange={(next) => change(k, next, first)}
                        rowAccessibilityLabel={
                          t("mobile.safety.consents.rowLabel", { label: metaLabel, state }) +
                          (v.askAgain ? `. ${t("mobile.safety.consents.askAgainRow")}` : "")
                        }
                        rowAccessibilityHint={t("mobile.safety.consents.rowHint", {
                          description: metaDescription,
                        })}
                        accessibilityLabel={metaLabel}
                      >
                        <Text className="pt-1 font-body text-xs text-muted">
                          {v.byName && v.at
                            ? t("mobile.safety.consents.stateBy", {
                                state,
                                name: v.byName,
                                date: shortDate(v.at),
                              })
                            : t("mobile.safety.consents.stateNotRecorded", { state })}
                        </Text>
                        {v.askAgain ? (
                          <Text className="pt-1 font-body-semibold text-xs text-warning">
                            {t("mobile.safety.consents.askAgainRow")}
                          </Text>
                        ) : null}
                      </SwitchRow>
                    );
                  })}
                </ListGroup>
              ) : null}

              <Section title={t("mobile.safety.common.history")}>
                {d.history.length ? (
                  <View className="overflow-hidden rounded-md border border-border bg-surface">
                    {d.history
                      .filter((h) => consentWords(h.kind))
                      .map((h, i) => (
                        <View
                          key={h.id}
                          accessible
                          accessibilityLabel={t("mobile.safety.consents.historyLabel", {
                            label: t(consentWords(h.kind)!.labelKey),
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
                              {t(consentWords(h.kind)!.labelKey)}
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
