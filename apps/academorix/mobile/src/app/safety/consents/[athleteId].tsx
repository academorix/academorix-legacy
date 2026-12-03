import { useRef } from "react";
import { useConsentCenter, useSetConsent } from "@academorix/api/react";
import { stableErrorCode } from "@academorix/api";
import { consentInForce, consentTextVersion, type Id } from "@academorix/domain";
import * as Haptics from "@/src/functions/haptics.function";
import { Stack, useLocalSearchParams } from "expo-router";
import { ListGroup } from "heroui-native";
import { EyeOff, RefreshCw, UserCheck } from "lucide-react-native";
import { Alert, Text, View } from "react-native";

import { useToast } from "@/src/functions/toast.function";
import { Callout } from "@/src/components/safety/callout";
import { FamilyConsentChildNotice } from "@/src/components/family-consent/child-consent-notice";
import { CardPhotoConsent } from "@/src/components/safety/card-photo-consent";
import { PaperFormCard } from "@/src/components/safety/paper-form-card";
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
  phoneConsentKindsFor,
  type PhoneConsentKind,
} from "@/src/components/safety/domain-labels";
import { useI18n, useTn } from "@/src/components/i18n/i18n";
import { useMarkFallback } from "@academorix/i18n/native";

/** The words for a record made after 18 that does not count: a guardian's own, or staff's. */
function afterAdultKey(basis: string | undefined) {
  return basis === undefined || basis === "person"
    ? "mobile.safety.consents.afterAdultGuardian"
    : "mobile.safety.consents.afterAdultStaff";
}

/**
 * One toggle per consent kind (confirm + haptic on change) and the full decision history, each
 * entry with the wording version it was given against when one was recorded (AI, A9). An adult
 * athlete (18+) reading their own (`self=1`, or the server's `viewer: "self"`) decides every kind
 * for themself, in the first person (R6, CTO ruling 28 Nov). Only the kinds the server lists in
 * `visibleKinds` are shown (D3: the academy's features that are on); a hidden kind keeps its
 * stored answer.
 *
 * R6: from 18 a guardian decides nothing new for the athlete (the server's `canDecide` is false):
 * the guardian still sees every answer, read-only, and a callout says the athlete decides now. The
 * athlete's own view asks them to answer every kind they have not answered themself yet
 * (`adultToAnswer`); until they do, the guardian's answer from their childhood stands.
 *
 * ACA-2125: a yes given to an older wording (ai, video_analysis, skills_challenges) comes back as
 * `askAgain` from the server. That row shows off with "answer again", and a callout asks for it:
 * the feature is paused until the person answers again. Nothing was deleted; the old decision
 * stays in the history.
 *
 * ACA-2584 (CTO ruling, FIG-88): a signed paper form staff put on file (photo, medical sharing,
 * emergency treatment, transport) shows as "Paper form on file", never as the guardian's own
 * answer. The guardian confirms it (it becomes their own decision, against this build's wording)
 * or withdraws it, effective at once.
 *
 * CTO ruling (1) (ACA-2584 r8): a legacy record made on or after the athlete's 18th birthday by a
 * guardian or staff stays in the history, labelled in words as not counted (`recordedAfterAdult`,
 * the server's answer).
 */
export default function ConsentCenter() {
  const { t } = useI18n();
  const tn = useTn();
  const mark = useMarkFallback();
  const { athleteId, self } = useLocalSearchParams<{ athleteId: Id<"athlete">; self?: string }>();
  const q = useConsentCenter(athleteId);
  // The adult athlete's own Consent Centre: the link says so, or the server does (R6).
  const asSelf = self === "1" || q.data?.viewer === "self";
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

  // Confirming a paper form makes it the guardian's own decision, against the words this build
  // shows (the server records who, when and the wording version).
  const confirmPaper = (kind: PhoneConsentKind, first: string) => {
    if (asking.current) return;
    asking.current = true;
    const label = t(CONSENT_KIND_KEYS[kind].labelKey);
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    Alert.alert(
      t("mobile.safety.consents.paper.confirmTitle", { label: label.toLowerCase() }),
      `${t(CONSENT_KIND_KEYS[kind].descriptionKey)} ${t("mobile.safety.consents.paper.confirmBody")} ${t("mobile.safety.consents.followBody", { first })}`,
      [
        {
          text: t("mobile.safety.common.cancel"),
          style: "cancel",
          onPress: () => {
            asking.current = false;
          },
        },
        {
          text: t("mobile.safety.consents.paper.confirm"),
          onPress: () => {
            asking.current = false;
            set.mutate(
              { athleteId, kind, granted: true, shownTextVersion: consentTextVersion(kind) },
              {
                onSuccess: () => {
                  void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                  toast.show({
                    variant: "success",
                    label: t("mobile.safety.consents.paper.confirmed"),
                  });
                },
                onError: (e) => {
                  if (stableErrorCode(e) === "safety_consent_wording_changed") void q.refetch();
                  toastFailure(toast, t("mobile.safety.common.couldntSave"), e);
                },
              },
            );
          },
        },
      ],
      {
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
          // phone has words for; an adult athlete decides every one of them (R6) that has signed
          // words of their own (ACA-3163: never a guardian's "my child" text).
          const kinds: readonly PhoneConsentKind[] = phoneConsentKindsFor(d.visibleKinds, asSelf);
          // R6: the server says whether the caller may decide (a guardian of an adult may not).
          const canDecide = d.canDecide !== false;
          const toAnswer = asSelf ? kinds.filter((k) => d.current[k].adultToAnswer === true) : [];
          // A paper form on file, waiting for the guardian (ACA-2584): shown apart, to confirm. R2:
          // also one received after the guardian's own no, which stays off until they confirm it.
          const onPaper =
            asSelf || !canDecide
              ? []
              : kinds.filter((k) => {
                  const v = d.current[k];
                  return (
                    (v.granted &&
                      v.basis !== undefined &&
                      v.basis !== "person" &&
                      Boolean(v.paperForm)) ||
                    (!v.granted && Boolean(v.pendingPaper))
                  );
                });
          return (
            <Screen onRefresh={() => q.refetch()}>
              <View className="flex-row items-center gap-3">
                <Face kind="athlete" size="lg" {...splitName(d.athleteName)} seed={athleteId} />
                <Text className="min-w-0 flex-1 font-body text-sm text-muted">
                  {asSelf
                    ? tn("mobile.safety.consents.introSelfAll")
                    : tn("mobile.safety.consents.intro", { first })}
                </Text>
              </View>

              {/* First-use family consent (owner decision 27 Nov 2026): AI, video and wearables
                  also wait for it; the server says whether it stands for this child. */}
              {!asSelf ? <FamilyConsentChildNotice athleteId={athleteId} /> : null}

              {toAnswer.length ? (
                <Callout
                  tone="warning"
                  icon={UserCheck}
                  title={t("mobile.safety.consents.adultTitle")}
                  testID="consents.adultToAnswer"
                >
                  {tn("mobile.safety.consents.adultBody")}
                </Callout>
              ) : null}

              {!canDecide ? (
                <Callout
                  tone="info"
                  icon={UserCheck}
                  title={t("mobile.safety.consents.adultGuardianTitle", { first })}
                  testID="consents.adultDecides"
                >
                  {tn("mobile.safety.consents.adultGuardianBody", { first })}
                </Callout>
              ) : null}

              {!asSelf && canDecide ? (
                <CardPhotoConsent
                  first={first}
                  // A yes to older words counts as no until answered again (ACA-2125), as in the rows.
                  granted={d.current.photo.granted && !d.current.photo.askAgain}
                  // A paper form names the staff member who put it on file, never as the decider.
                  byName={
                    (d.current.photo.basis ?? "person") === "person" ? d.current.photo.byName : null
                  }
                  at={d.current.photo.at}
                  pending={set.isPending}
                  onAgree={() => change("photo", true, first)}
                  onWithdraw={() => change("photo", false, first)}
                />
              ) : null}

              {onPaper.map((k) => {
                const v = d.current[k];
                const waiting = !v.granted ? (v.pendingPaper ?? null) : null;
                const paperForm = waiting ?? v.paperForm;
                return paperForm ? (
                  <PaperFormCard
                    key={k}
                    athleteId={athleteId}
                    first={first}
                    label={t(CONSENT_KIND_KEYS[k].labelKey)}
                    labelKey={CONSENT_KIND_KEYS[k].labelKey}
                    paperForm={paperForm}
                    waiting={waiting !== null}
                    pending={set.isPending}
                    onConfirm={() => confirmPaper(k, first)}
                    onWithdraw={() => change(k, false, first)}
                  />
                ) : null;
              })}

              {kinds.some((k) => d.current[k].askAgain) ? (
                <Callout
                  tone="warning"
                  icon={RefreshCw}
                  title={t("mobile.safety.consents.askAgainTitle")}
                >
                  {asSelf
                    ? tn("mobile.safety.consents.askAgainBodySelf")
                    : tn("mobile.safety.consents.askAgainBody", { first })}
                </Callout>
              ) : null}

              {!asSelf && !(d.current.photo.granted && !d.current.photo.askAgain) ? (
                <Callout
                  tone="info"
                  icon={EyeOff}
                  title={t("mobile.safety.consents.blurredTitle", { first })}
                >
                  {tn("mobile.safety.consents.blurredBody", { first })}
                </Callout>
              ) : null}

              {kinds.length ? (
                <ListGroup className="rounded-md">
                  {kinds.map((k) => {
                    const v = d.current[k];
                    const meta = CONSENT_KIND_KEYS[k];
                    const metaLabel = t(meta.labelKey);
                    // `kinds` holds, for an adult athlete, only kinds with self words.
                    const metaDescriptionKey = asSelf
                      ? (meta.descriptionSelfKey ?? null)
                      : meta.descriptionKey;
                    if (metaDescriptionKey === null) return null;
                    const metaDescription = t(metaDescriptionKey);
                    // A yes to older words counts as off until answered again (the server's answer);
                    // so does an unconfirmed legacy tick past the grace the server set (R4).
                    const on = !v.askAgain && consentInForce(k, v);
                    const state = on ? t("mobile.safety.common.on") : t("mobile.safety.common.off");
                    return (
                      <SwitchRow
                        key={k}
                        testID={`consents.row.${k}`}
                        switchTestID={`consents.switch.${k}`}
                        // ACA-3020: the consent words in the approved English are marked lang="en".
                        title={mark(meta.labelKey, metaLabel)}
                        description={mark(metaDescriptionKey, metaDescription)}
                        selected={on}
                        disabled={set.isPending || !canDecide}
                        blockRow={set.isPending || !canDecide}
                        onRowPress={() => {
                          if (canDecide) change(k, !on, first);
                        }}
                        onSelectedChange={(next) => {
                          if (canDecide) change(k, next, first);
                        }}
                        rowAccessibilityLabel={
                          t("mobile.safety.consents.rowLabel", { label: metaLabel, state }) +
                          (v.askAgain ? `. ${t("mobile.safety.consents.askAgainRow")}` : "") +
                          (asSelf && v.adultToAnswer
                            ? `. ${t("mobile.safety.consents.adultRow")}`
                            : "")
                        }
                        rowAccessibilityHint={t("mobile.safety.consents.rowHint", {
                          description: metaDescription,
                        })}
                        accessibilityLabel={metaLabel}
                      >
                        <Text className="pt-1 font-body text-xs text-muted">
                          {on && v.basis !== undefined && v.basis !== "person"
                            ? t("mobile.safety.consents.paper.row")
                            : v.byName && v.at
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
                        {asSelf && v.adultToAnswer ? (
                          <Text className="pt-1 font-body-semibold text-xs text-warning">
                            {t("mobile.safety.consents.adultRow")}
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
                          accessibilityHint={
                            h.recordedAfterAdult
                              ? t(afterAdultKey(h.basis))
                              : h.supersedes
                                ? t("mobile.safety.consents.supersededGuardian")
                                : undefined
                          }
                          className={`gap-1 px-4 py-3 ${i ? "border-t border-border" : ""}`}
                        >
                          <View className="flex-row items-center justify-between gap-2">
                            <Text className="font-body-semibold text-sm text-foreground">
                              {tn(consentWords(h.kind)!.labelKey)}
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
                          {h.supersedes ? (
                            <Text className="font-body text-xs text-muted">
                              {t("mobile.safety.consents.supersededGuardian")}
                            </Text>
                          ) : null}
                          {h.recordedAfterAdult ? (
                            <Text className="font-body-semibold text-xs text-warning">
                              {t(afterAdultKey(h.basis))}
                            </Text>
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
