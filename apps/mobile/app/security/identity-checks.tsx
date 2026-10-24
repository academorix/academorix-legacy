import { isApiError, type VerificationCaseSummary, type VerificationStatus } from "@academorix/api";
import {
  useAppealVerificationCase,
  useMyVerificationChecks,
  useStartVerificationCheck,
} from "@academorix/api/react";
import * as WebBrowser from "expo-web-browser";
import { Button, ListGroup } from "heroui-native";
import { useState } from "react";
import { Text, View } from "react-native";

import { ButtonSpinner } from "@/components/ui/button-spinner";
import { Pill } from "@/components/ui/pill";
import { QueryState, Screen } from "@/components/ui/screen";
import { Eyebrow } from "@/components/ui/typography";
import { consoleUrl } from "@/lib/console-url";
import * as Haptics from "@/lib/haptics";
import { useI18n } from "@/lib/i18n";
import { useToast } from "@/lib/toast";

/*
 * Settings → Identity checks (row 17.6): the checks the academy asked of me (staff onboarding,
 * guardian step-up) and my part in its business check. "Verify my identity" records consent to
 * the notice shown (its version goes with it) and opens the provider's hosted page; a rejected
 * check can be sent back to a reviewer once. A verified result never grants a role.
 */

/** Same notice as the console's person check (verification-checks.tsx); bump both together. */
const NOTICE = "kyc-notice-2026-10";

const STARTABLE: readonly VerificationStatus[] = [
  "not_started",
  "session_created",
  "provider_error",
];

type Tone = "success" | "danger" | "warning" | "info";
const tone = (s: VerificationStatus): Tone =>
  s === "verified"
    ? "success"
    : s === "rejected" || s === "expired" || s === "cancelled" || s === "provider_error"
      ? "danger"
      : s === "not_started"
        ? "info"
        : "warning";

export default function IdentityChecksScreen() {
  const { t } = useI18n();
  const q = useMyVerificationChecks();

  return (
    <Screen contentClassName="gap-6" onRefresh={() => q.refetch()}>
      <Text className="px-1 font-body text-base leading-6 text-muted">
        {t("console.verification.mine.notice")}
      </Text>
      <View className="gap-3">
        <Eyebrow className="px-1">{t("console.verification.mine.title")}</Eyebrow>
        <QueryState query={q}>
          {(d) =>
            d.items.length === 0 ? (
              <Text className="px-1 font-body text-sm text-muted">
                {t("mobile.verification.empty")}
              </Text>
            ) : (
              <ListGroup className="rounded-md">
                {d.items.map((c) => (
                  <CheckRow key={c.id} c={c} onDone={() => void q.refetch()} />
                ))}
              </ListGroup>
            )
          }
        </QueryState>
      </View>
      <Text className="px-1 font-body text-sm text-muted">
        {t("console.verification.business.noRoleBody")}
      </Text>
    </Screen>
  );
}

function CheckRow({ c, onDone }: { c: VerificationCaseSummary; onDone: () => void }) {
  const { t, locale } = useI18n();
  const { toast } = useToast();
  const start = useStartVerificationCheck();
  const appeal = useAppealVerificationCase();
  const [busy, setBusy] = useState(false);
  const purpose = t.dynamic(`console.verification.purpose.${c.purpose}`, c.purpose);
  const status = t.dynamic(`console.verification.status.${c.status}`, c.status);
  const canStart = STARTABLE.includes(c.status) && c.attemptsLeft > 0;

  const fail = (e: unknown) => {
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    toast.show({
      variant: "danger",
      label: isApiError(e) ? e.message : t("mobile.auth.error.generic"),
    });
  };

  const run = async () => {
    setBusy(true);
    try {
      // The provider sends the browser back to the console's security page (https only).
      const back = consoleUrl("/me/security");
      const r = await start.mutateAsync({
        caseId: c.id,
        noticeVersion: NOTICE,
        locale,
        returnUrl: back?.startsWith("https://") ? back : undefined,
      });
      await WebBrowser.openBrowserAsync(r.launchUrl);
      onDone();
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };

  const ask = async () => {
    try {
      await appeal.mutateAsync({ caseId: c.id });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      toast.show({ variant: "success", label: t("console.verification.appealed") });
    } catch (e) {
      fail(e);
    }
  };

  const label =
    c.reason && c.status === "not_started"
      ? t("console.verification.tryAgain")
      : c.consented
        ? t("console.verification.continue")
        : t("console.verification.verifyMe");

  return (
    <ListGroup.Item accessible={false}>
      <ListGroup.ItemContent className="gap-2">
        <ListGroup.ItemTitle className="font-body-semibold">{purpose}</ListGroup.ItemTitle>
        <View className="flex-row flex-wrap items-center gap-2">
          <Pill label={status} tone={tone(c.status)} />
          {canStart ? (
            <Button
              size="sm"
              variant="secondary"
              isDisabled={busy}
              accessibilityLabel={`${label}: ${purpose}`}
              onPress={() => void run()}
            >
              {busy ? <ButtonSpinner /> : null}
              <Button.Label className="font-body-semibold">{label}</Button.Label>
            </Button>
          ) : null}
          {c.status === "rejected" ? (
            <Button
              size="sm"
              variant="ghost"
              isDisabled={appeal.isPending}
              accessibilityLabel={`${t("console.verification.appeal")}: ${purpose}`}
              onPress={() => void ask()}
            >
              <Button.Label className="font-body-semibold">
                {t("console.verification.appeal")}
              </Button.Label>
            </Button>
          ) : null}
        </View>
      </ListGroup.ItemContent>
    </ListGroup.Item>
  );
}
