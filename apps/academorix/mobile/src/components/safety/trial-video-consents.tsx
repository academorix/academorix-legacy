/*
 * Trial video consent, the family's own answer (ACA-2584, CTO ruling 28 Nov 2026, FIG-88). Staff
 * never record the family's yes: at most they put the family's signed paper form on file, which
 * shows here as "Paper form on file". The guardian who made the trial request confirms it (their
 * own decision, against the consent text on screen), agrees fresh, or withdraws (the clips and
 * numbers are deleted at once). The list is the server's (`myTrialVideoConsents`): only that
 * guardian's own trial requests; nothing shows while the feature is off (not_found) or empty.
 * R6: from 18 the trialist decides (`canDecide` false, the server's answer): the guardian reads the
 * consent, with no buttons the server would refuse, and a line that says why.
 */
import type { MyTrialVideoConsent } from "@academorix/api";
import {
  useMyTrialVideoConsents,
  useSetMyTrialVideoConsent,
  useTrialVideoPaperFormFileUrl,
} from "@academorix/api/react";
import * as Haptics from "@/src/functions/haptics.function";
import { Button } from "heroui-native";
import { Video } from "lucide-react-native";
import { useRef } from "react";
import { Alert, Linking, Text, View } from "react-native";

import { toastFailure } from "@/src/components/commerce/feedback";
import { ButtonSpinner } from "@/src/components/ui/button-spinner";
import { Icon } from "@/src/components/ui/icon";
import { Pill } from "@/src/components/ui/pill";
import { Section } from "@/src/components/ui/section";
import { shortDate } from "@/src/functions/format.function";
import { useI18n, useTn } from "@/src/components/i18n/i18n";
import { useToast } from "@/src/functions/toast.function";

type Standing = "valid" | "paper" | "askAgain" | "refused" | "none";

function standing(c: MyTrialVideoConsent["consent"]): Standing {
  if (!c) return "none";
  // R2: a paper form received after your own no waits for you: confirm or withdraw it.
  if (c.pending === true) return "paper";
  if (!c.granted) return "refused";
  if (!c.valid) return "askAgain";
  return c.givenBy === "paper_form" ? "paper" : "valid";
}

const STANDING_KEY = {
  valid: "mobile.trialVideo.state.valid",
  paper: "mobile.safety.consents.paper.title",
  askAgain: "mobile.trialVideo.state.askAgain",
  refused: "mobile.trialVideo.state.refused",
  none: "mobile.trialVideo.state.none",
} as const satisfies Record<Standing, string>;

const STANDING_TONE = {
  valid: "success",
  paper: "neutral",
  askAgain: "warning",
  refused: "neutral",
  none: "neutral",
} as const satisfies Record<Standing, "success" | "neutral" | "warning">;

export function TrialVideoConsents() {
  const { t } = useI18n();
  const q = useMyTrialVideoConsents();
  const items = q.data?.items ?? [];
  if (!q.data || items.length === 0) return null;
  return (
    <Section title={t("mobile.trialVideo.title")} pictogram="guardian">
      <Text className="px-1 font-body text-sm text-muted">{t("mobile.trialVideo.intro")}</Text>
      {items.map((x) => (
        <TrialVideoConsentCard key={x.candidateId} item={x} textVersion={q.data.textVersion} />
      ))}
    </Section>
  );
}

function TrialVideoConsentCard({
  item: x,
  textVersion,
}: {
  item: MyTrialVideoConsent;
  textVersion: string;
}) {
  const { t } = useI18n();
  const tn = useTn();
  const { toast } = useToast();
  const set = useSetMyTrialVideoConsent();
  const asking = useRef(false);
  const s = standing(x.consent);
  const paper = x.consent?.givenBy === "paper_form" ? (x.consent.paperForm ?? null) : null;
  const scan = useTrialVideoPaperFormFileUrl(paper?.hasFile ? x.candidateId : null);
  const first = x.childFirstName;

  const answer = (granted: boolean) => {
    if (asking.current) return;
    asking.current = true;
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    Alert.alert(
      granted
        ? t("mobile.trialVideo.agreeTitle", { first })
        : t("mobile.trialVideo.withdrawTitle", { first }),
      granted
        ? t("console.trialVideo.consent.text.guardian")
        : t("mobile.trialVideo.withdrawBody", { first }),
      [
        {
          text: t("mobile.safety.common.cancel"),
          style: "cancel",
          onPress: () => {
            asking.current = false;
          },
        },
        {
          text: granted
            ? s === "paper"
              ? t("mobile.safety.consents.paper.confirm")
              : t("mobile.trialVideo.agree")
            : t("mobile.safety.consents.paper.withdraw"),
          style: granted ? "default" : "destructive",
          onPress: () => {
            asking.current = false;
            set.mutate(
              // A yes names the consent text on screen; the server refuses another one.
              { candidateId: x.candidateId, granted, ...(granted ? { textVersion } : {}) },
              {
                onSuccess: () => {
                  void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                  toast.show({
                    variant: "success",
                    label: granted
                      ? t("mobile.trialVideo.saved")
                      : t("mobile.trialVideo.withdrawn"),
                  });
                },
                onError: (e) => toastFailure(toast, t("mobile.safety.common.couldntSave"), e),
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

  const scanUrl = scan.data?.url ?? null;
  return (
    <View
      testID={`trialVideo.${x.candidateId}`}
      className="gap-3 rounded-lg border border-border bg-surface p-4"
    >
      <View className="flex-row items-center gap-3">
        <View className="size-10 items-center justify-center rounded-full bg-surface-secondary">
          <Icon as={Video} size={20} color="foreground" />
        </View>
        <Text
          accessibilityRole="header"
          className="min-w-0 flex-1 font-heading-bold text-lg text-foreground"
        >
          {first}
        </Text>
        <Pill label={t(STANDING_KEY[s])} tone={STANDING_TONE[s]} />
      </View>
      {paper ? (
        <Text className="font-body text-sm text-muted">
          {x.consent?.pending === true ? (
            tn("mobile.trialVideo.pendingBody", { first, date: shortDate(paper.attestedAt) })
          ) : paper.legacy || paper.formVersion === null ? (
            tn("mobile.safety.consents.paper.bodyLegacy", { date: shortDate(paper.attestedAt) })
          ) : (
            <>
              {tn("mobile.trialVideo.paperBody", { first, date: shortDate(paper.attestedAt) })}{" "}
              {tn("mobile.safety.consents.paper.version", { version: paper.formVersion })}
            </>
          )}
        </Text>
      ) : null}
      {scanUrl ? (
        <Button
          variant="ghost"
          accessibilityRole="link"
          accessibilityLabel={t("mobile.safety.consents.paper.openScan")}
          onPress={() => void Linking.openURL(scanUrl)}
        >
          <Button.Label className="font-body-semibold">
            {t("mobile.safety.consents.paper.openScan")}
          </Button.Label>
        </Button>
      ) : null}
      {x.canDecide ? null : (
        <Text
          testID={`trialVideo.${x.candidateId}.adultDecides`}
          className="font-body text-sm text-muted"
        >
          {t("mobile.trialVideo.adultDecides", { first })}
        </Text>
      )}
      <View className="flex-row gap-2">
        {x.canDecide && s !== "valid" ? (
          <Button
            className="flex-1"
            accessibilityLabel={
              s === "paper"
                ? t("mobile.trialVideo.confirmA11y", { first })
                : t("mobile.trialVideo.agreeA11y", { first })
            }
            isDisabled={set.isPending}
            onPress={() => answer(true)}
          >
            {set.isPending ? <ButtonSpinner /> : null}
            <Button.Label className="font-body-semibold">
              {s === "paper"
                ? t("mobile.safety.consents.paper.confirm")
                : t("mobile.trialVideo.agree")}
            </Button.Label>
          </Button>
        ) : null}
        {x.canDecide && (s === "valid" || s === "paper" || s === "askAgain") ? (
          <Button
            className="flex-1"
            variant="secondary"
            accessibilityLabel={t("mobile.trialVideo.withdrawA11y", { first })}
            isDisabled={set.isPending}
            onPress={() => answer(false)}
          >
            <Button.Label className="font-body-semibold">
              {t("mobile.safety.consents.paper.withdraw")}
            </Button.Label>
          </Button>
        ) : null}
      </View>
    </View>
  );
}
