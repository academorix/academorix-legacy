import {
  useFamilyConsentStatus,
  useGiveFamilyConsent,
  useWithdrawFamilyConsent,
} from "@academorix/api/react";
import { stableErrorCode } from "@academorix/api";
import {
  FAMILY_CONSENT_VERSION,
  FAMILY_CONSENT_WORDING_KEYS,
  familyConsentAnswerMode,
  familyConsentDocumentUrl,
  familyConsentStepMode,
  type FamilyConsentDocumentKind,
} from "@academorix/domain";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";
import { Redirect, router, Stack } from "expo-router";
import { Button } from "heroui-native";
import { CirclePause, MapPin, Users, type LucideIcon } from "lucide-react-native";
import { useState } from "react";
import { Alert, ScrollView, Text, View } from "react-native";

import { toastFailure } from "@/src/components/commerce/feedback";
import { Callout } from "@/src/components/safety/callout";
import { ButtonSpinner } from "@/src/components/ui/button-spinner";
import { CheckField } from "@/src/components/ui/check-field";
import { ExternalLink } from "@/src/components/ui/external-mark";
import { Icon } from "@/src/components/ui/icon";
import { Rise } from "@/src/components/ui/rise";
import { QueryPending } from "@/src/components/ui/screen";
import { SafeAreaView } from "@/src/components/ui/styled";
import { ToneGlow } from "@/src/components/ui/tone-glow";
import { Eyebrow, Title } from "@/src/components/ui/typography";
import { markFamilyConsentReadOnlySeen } from "@/src/functions/family-consent.function";
import { formatDateIn } from "@/src/functions/format.function";
import * as Haptics from "@/src/functions/haptics.function";
import { T, useI18n, useTn } from "@/src/components/i18n/i18n";
import { useMarkFallback } from "@academorix/i18n/native";
import { verticalScrollProps } from "@/src/functions/scroll.function";
import { useSession } from "@/src/components/session/session";
import { useToast } from "@/src/functions/toast.function";

const POINTS: readonly {
  icon: LucideIcon;
  title: AcademorixMessageKey;
  body: AcademorixMessageKey;
}[] = [
  { icon: Users, title: "familyConsent.point.use.title", body: "familyConsent.point.use.body" },
  {
    // Lines that say where data is stored or processed: the map pin, then the place in words (the
    // body names it). Never the database icon (it does not say "location"), never the globe (that is
    // the language switcher's) and never a flag (ui.md "Flags", CTO 30 Nov 2026, ACA-2872 r2).
    icon: MapPin,
    title: "familyConsent.point.storage.title",
    body: FAMILY_CONSENT_WORDING_KEYS.storage,
  },
  {
    icon: MapPin,
    title: "familyConsent.point.processing.title",
    body: FAMILY_CONSENT_WORDING_KEYS.processing,
  },
  {
    icon: CirclePause,
    title: "familyConsent.point.until.title",
    body: "familyConsent.point.until.body",
  },
];

const DOCUMENT_LABEL: Record<FamilyConsentDocumentKind, AcademorixMessageKey> = {
  privacy_notice: "familyConsent.document.privacy_notice",
  dpa: "familyConsent.document.dpa",
  sub_processors: "familyConsent.document.sub_processors",
};

/**
 * First-use family consent (owner decision of 27 Nov 2026, FIG-88; HIGH). A parent or guardian
 * answers it before the app opens, in the first run after the academy and profile are chosen, and
 * again whenever its version changes: what is processed, where it is stored and where AI and video
 * are processed (the catalogue's `familyConsent.point.*`; the storage and processing words are the
 * one source shared with the console, `FAMILY_CONSENT_WORDING_KEYS`), with
 * the privacy notice, the DPA and its sub-processors linked. "Agree and continue" records it
 * through `useGiveFamilyConsent` (channel `mobile`) with the version of the words this build
 * carries (`FAMILY_CONSENT_VERSION`), never the server's: when the server asks for another version
 * (an older store build or update), the step asks to update the app instead of offering Agree. The server decides when this step blocks and
 * what the gated features may do (video analysis, Academorix AI, wearables); this screen only draws
 * its answer. Opened from Settings once given, it shows the consent with a way to withdraw.
 * No child's name, no analytics.
 */
export default function FamilyConsentScreen() {
  const { t, locale, format } = useI18n();
  const tn = useTn();
  const mark = useMarkFallback();
  const status = useFamilyConsentStatus();
  const give = useGiveFamilyConsent();
  const withdraw = useWithdrawFamilyConsent();
  const { signOut, me } = useSession();
  const { toast } = useToast();
  const [agreed, setAgreed] = useState(false);

  if (!status.data)
    return (
      <SafeAreaView className="flex-1 bg-background" edges={["top", "bottom"]}>
        {/* The heading of a failed load draws the key marked when it falls back (ACA-3020). */}
        <QueryPending
          query={status}
          rows={3}
          title={t("familyConsent.settings.row")}
          titleKey="familyConsent.settings.row"
        />
      </SafeAreaView>
    );
  const s = status.data;
  const mode = familyConsentStepMode(s);
  if (mode === "not_needed") return <Redirect href="/" />;
  const blocking = mode !== "given";
  const again = mode === "again";
  const readOnly = mode === "read_only";
  // The words on screen are this build's; a yes to another version would record unseen words.
  const outdated = blocking && !readOnly && familyConsentAnswerMode(s.version) === "update";
  const busy = give.isPending || withdraw.isPending;

  const agree = () => {
    if (!agreed) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      return;
    }
    give.mutate(
      { version: FAMILY_CONSENT_VERSION, channel: "mobile" },
      {
        onSuccess: () => {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          toast.show({ variant: "success", label: t("familyConsent.agree.saved") });
          // Back to the entry route: the first run goes on (journeys, then home).
          router.replace("/");
        },
        onError: (e) => {
          // The words moved on while the step was open: nothing was recorded; the fresh answer
          // shows the update notice (this build carries the older words).
          if (stableErrorCode(e) === "safety_family_consent_version_changed") {
            setAgreed(false);
            void status.refetch();
          }
          toastFailure(toast, t("mobile.safety.common.couldntSave"), e);
        },
      },
    );
  };

  const confirmWithdraw = () => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    Alert.alert(t("familyConsent.withdraw.title"), t("familyConsent.withdraw.body"), [
      { text: t("common.cancel"), style: "cancel" },
      {
        text: t("familyConsent.withdraw.confirm"),
        style: "destructive",
        onPress: () =>
          withdraw.mutate(
            { channel: "mobile" },
            {
              onSuccess: () => {
                void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                toast.show({ variant: "success", label: t("familyConsent.withdraw.done") });
              },
              onError: (e) => toastFailure(toast, t("mobile.safety.common.couldntSave"), e),
            },
          ),
      },
    ]);
  };

  const body = (
    <View className="flex-1 bg-background">
      <ToneGlow testID="familyConsent.glow" height={240} />
      <ScrollView
        {...verticalScrollProps()}
        contentContainerClassName="gap-6 px-5 pb-12 pt-6"
        testID="familyConsent.screen"
      >
        <Rise index={0} className="gap-2">
          {blocking ? <Eyebrow>{tn("familyConsent.step.eyebrow")}</Eyebrow> : null}
          <Title>
            {blocking
              ? again
                ? tn("familyConsent.step.titleAgain")
                : tn("familyConsent.step.title")
              : tn("familyConsent.given.title")}
          </Title>
          <Text className="font-body text-sm leading-5 text-muted">
            {again ? tn("familyConsent.step.introAgain") : tn("familyConsent.step.intro")}
          </Text>
        </Rise>

        {readOnly ? (
          <Rise index={1}>
            <Callout tone="warning" title={tn("familyConsent.child.offTitle")}>
              {tn("familyConsent.readOnly.body")}
            </Callout>
          </Rise>
        ) : null}

        {s.given && !blocking ? (
          <Rise index={1}>
            <Callout tone="success" title={tn("familyConsent.given.title")}>
              {/* One English sentence when the line falls back: marked as one run (ACA-3020). */}
              {mark(
                "familyConsent.given.on",
                `${t("familyConsent.given.on", {
                  // The date in the sentence's own language: English inside the English line.
                  date: formatDateIn(s.given.at, t.langOf("familyConsent.given.on"), (v) =>
                    format.date(v, "long"),
                  ),
                  version: s.given.version,
                })}${s.given.channel ? ` · ${t(`familyConsent.given.channel.${s.given.channel}`)}` : ""}`,
              )}
            </Callout>
          </Rise>
        ) : null}

        <Rise index={2}>
          <View className="gap-4 rounded-lg border border-border bg-surface p-4">
            {POINTS.map((p) => (
              <View
                key={p.title}
                className="flex-row items-start gap-3"
                accessible
                accessibilityLabel={`${t(p.title)}. ${t(p.body)}`}
                // A point shown in English inside another language is read out as English.
                accessibilityLanguage={t.langOf(p.body) ?? undefined}
              >
                <View className="size-10 items-center justify-center rounded-md bg-accent-soft">
                  <Icon as={p.icon} size={20} color="foreground" />
                </View>
                <View className="min-w-0 flex-1 gap-0.5">
                  <Text className="font-body-semibold text-base text-foreground">
                    <T k={p.title} />
                  </Text>
                  <Text className="font-body text-sm leading-5 text-muted">
                    <T k={p.body} />
                  </Text>
                </View>
              </View>
            ))}
          </View>
        </Rise>

        <Rise index={3} className="gap-1">
          <Text className="font-body-semibold text-sm text-foreground" accessibilityRole="header">
            {tn("familyConsent.documents")}
          </Text>
          {s.documents.map((d) => (
            <ExternalLink
              key={d.kind}
              testID={`familyConsent.doc.${d.kind}`}
              label={t(DOCUMENT_LABEL[d.kind])}
              labelKey={DOCUMENT_LABEL[d.kind]}
              url={familyConsentDocumentUrl(d.path, locale)}
            />
          ))}
          <Text className="font-body text-xs text-muted">
            {tn("familyConsent.step.version", { version: FAMILY_CONSENT_VERSION })}
          </Text>
        </Rise>

        <Rise index={4} className="gap-3">
          {outdated ? (
            <Callout
              tone="warning"
              title={tn("familyConsent.outdated.appTitle")}
              testID="familyConsent.outdated"
            >
              {tn("familyConsent.outdated.appBody")}
            </Callout>
          ) : null}
          {blocking && !readOnly && !outdated ? (
            <>
              <CheckField
                testID="familyConsent.agree"
                checked={agreed}
                onCheckedChange={(v) => {
                  void Haptics.selectionAsync();
                  setAgreed(v);
                }}
                accessibilityLabel={t("familyConsent.agree.label")}
                isDisabled={busy}
                className="min-h-11 flex-row items-start gap-3 rounded-lg border border-border bg-surface p-4"
              >
                <Text className="min-w-0 flex-1 font-body text-sm leading-5 text-foreground">
                  {tn("familyConsent.agree.label")}
                </Text>
              </CheckField>
              <Button
                size="lg"
                testID="familyConsent.continue"
                isDisabled={!agreed || busy}
                onPress={agree}
                accessibilityLabel={t("familyConsent.agree.continue")}
                accessibilityHint={agreed ? undefined : t("familyConsent.agree.needed")}
              >
                {give.isPending ? <ButtonSpinner /> : null}
                <Button.Label className="font-body-semibold">
                  {give.isPending
                    ? tn("familyConsent.agree.saving")
                    : tn("familyConsent.agree.continue")}
                </Button.Label>
              </Button>
            </>
          ) : null}
          {readOnly ? (
            <Button
              size="lg"
              testID="familyConsent.readOnlyContinue"
              accessibilityLabel={t("familyConsent.readOnly.continue")}
              onPress={() => {
                markFamilyConsentReadOnlySeen();
                void Haptics.selectionAsync();
                router.replace("/");
              }}
            >
              <Button.Label className="font-body-semibold">
                {tn("familyConsent.readOnly.continue")}
              </Button.Label>
            </Button>
          ) : null}
          {blocking && (me?.memberships.length ?? 0) >= 2 ? (
            <Button
              size="lg"
              variant="ghost"
              testID="familyConsent.switchAcademy"
              accessibilityLabel={t("mobile.security.required.switchAcademy")}
              onPress={() => router.push("/switch-academy")}
            >
              <Button.Label className="font-body-semibold">
                {t("mobile.security.required.switchAcademy")}
              </Button.Label>
            </Button>
          ) : null}
          {blocking ? (
            <Button
              size="lg"
              variant="ghost"
              testID="familyConsent.signOut"
              accessibilityLabel={t("mobile.me.signOut")}
              onPress={() => void signOut()}
            >
              <Button.Label className="font-body-semibold">{t("mobile.me.signOut")}</Button.Label>
            </Button>
          ) : (
            <Button
              size="lg"
              variant="danger-soft"
              testID="familyConsent.withdraw"
              isDisabled={busy || !s.canRecord}
              accessibilityLabel={t("familyConsent.withdraw.action")}
              onPress={confirmWithdraw}
            >
              {withdraw.isPending ? <ButtonSpinner /> : null}
              <Button.Label className="font-body-semibold">
                {tn("familyConsent.withdraw.action")}
              </Button.Label>
            </Button>
          )}
        </Rise>
      </ScrollView>
    </View>
  );

  return (
    <>
      {/* Blocking: no header and no swipe back. From Settings: a normal pushed screen. */}
      <Stack.Screen
        options={{
          headerShown: !blocking,
          gestureEnabled: !blocking,
          title: t("familyConsent.settings.row"),
        }}
      />
      {blocking ? (
        <SafeAreaView className="flex-1 bg-background" edges={["top"]}>
          {body}
        </SafeAreaView>
      ) : (
        body
      )}
    </>
  );
}
