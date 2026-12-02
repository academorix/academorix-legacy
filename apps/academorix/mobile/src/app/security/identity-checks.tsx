import type { VerificationCaseSummary, VerificationStatus } from "@academorix/api";
import {
  useAppealVerificationCase,
  useMyVerificationChecks,
  useStartVerificationCheck,
} from "@academorix/api/react";
import * as WebBrowser from "expo-web-browser";
import { Button } from "heroui-native";
import { BusyButton } from "@/src/components/ui/busy-button";
import { useState } from "react";
import { Text, View } from "react-native";

import { toastFailure } from "@/src/components/commerce/feedback";
import { CalmNotice } from "@/src/components/security/calm-notice";
import { Empty } from "@/src/components/ui/empty";
import { ExternalMark } from "@/src/components/ui/external-mark";
import { Pill } from "@/src/components/ui/pill";
import { QueryState, Screen } from "@/src/components/ui/screen";
import { Eyebrow } from "@/src/components/ui/typography";
import { consoleUrl } from "@/src/functions/console-url.function";
import * as Haptics from "@/src/functions/haptics.function";
import { useI18n, useTn } from "@/src/components/i18n/i18n";
import { useToast } from "@/src/functions/toast.function";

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
  const tn = useTn();
  const q = useMyVerificationChecks();

  return (
    <Screen contentClassName="gap-6" onRefresh={() => q.refetch()}>
      <Text className="px-1 font-body text-base leading-6 text-muted">
        {tn("console.verification.mine.notice")}
      </Text>
      <CalmNotice testID="identityChecks.handover" text={t("mobile.security.identity.handover")} />
      <View className="gap-3">
        <Eyebrow className="px-1">{t("console.verification.mine.title")}</Eyebrow>
        <QueryState query={q}>
          {(d) =>
            d.items.length === 0 ? (
              <Empty
                compact
                calm
                illustration="security"
                testID="identityChecks.empty"
                title={t("mobile.verification.empty")}
              />
            ) : (
              <View className="gap-3" testID="identityChecks.list">
                {d.items.map((c) => (
                  <CheckRow key={c.id} c={c} onDone={() => void q.refetch()} />
                ))}
              </View>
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

  const fail = (e: unknown) => toastFailure(toast, t("mobile.auth.error.generic"), e);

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
    <View
      testID={`identityChecks.row.${c.id}`}
      className="gap-3 rounded-lg border border-border bg-surface p-3"
    >
      <View className="flex-row items-center justify-between gap-3">
        <Text
          numberOfLines={2}
          maxFontSizeMultiplier={1.4}
          className="min-w-0 flex-1 font-body-semibold text-base text-foreground"
        >
          {purpose}
        </Text>
        <Pill label={status} tone={tone(c.status)} />
      </View>
      {canStart || c.status === "rejected" ? (
        <View className="flex-row flex-wrap items-center gap-2">
          {canStart ? (
            <BusyButton
              busy={busy}
              size="sm"
              variant="secondary"
              testID={`identityChecks.start.${c.id}`}
              isDisabled={busy}
              accessibilityLabel={t("mobile.kit.external.opens", { label: `${label}: ${purpose}` })}
              onPress={() => void run()}
            >
              <Button.Label className="font-body-semibold">{label}</Button.Label>
              <ExternalMark />
            </BusyButton>
          ) : null}
          {c.status === "rejected" ? (
            <Button
              size="sm"
              variant="ghost"
              testID={`identityChecks.appeal.${c.id}`}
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
      ) : null}
    </View>
  );
}
