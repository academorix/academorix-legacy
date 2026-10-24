import type { VerificationCaseSummary, VerificationStatus } from "@academorix/api";
import {
  useAppealVerificationCheck,
  useMyVerificationChecks,
  useStartVerificationCheck,
} from "@academorix/api/react";
import * as WebBrowser from "expo-web-browser";
import { Button, ListGroup } from "heroui-native";
import { useState } from "react";
import { Text, View } from "react-native";

import { toastFailure, toastSuccess } from "@/components/commerce/feedback";
import { ButtonSpinner } from "@/components/ui/button-spinner";
import { Pill, type Tone } from "@/components/ui/pill";
import { QueryState, Screen } from "@/components/ui/screen";
import { useI18n } from "@/lib/i18n";
import { useToast } from "@/lib/toast";

/*
 * Settings → Identity checks (ACA-262, the person's side on mobile; console has /me/security):
 * the checks my academy asked of me. "Verify" records consent to the notice shown, then opens
 * the provider's hosted page in the in-app browser; closing it refetches. A rejected check offers
 * one appeal — the server enforces once + the window and answers why not otherwise.
 */

/** Bump with the notice wording (en / ar / ru) — same notice as the console's person check. */
const NOTICE = "kyc-notice-2026-10";

const STARTABLE: readonly VerificationStatus[] = [
  "not_started",
  "session_created",
  "provider_error",
];

const TONE: Partial<Record<VerificationStatus, Tone>> = {
  verified: "success",
  rejected: "danger",
  expired: "danger",
  cancelled: "danger",
  provider_error: "danger",
  not_started: "neutral",
};

export default function IdentityChecksScreen() {
  const { t, locale } = useI18n();
  const { toast } = useToast();
  const list = useMyVerificationChecks();
  const start = useStartVerificationCheck();
  const appeal = useAppealVerificationCheck();
  const [busy, setBusy] = useState<string | null>(null);

  async function verify(c: VerificationCaseSummary) {
    setBusy(c.id);
    try {
      const r = await start.mutateAsync({ caseId: c.id, noticeVersion: NOTICE, locale });
      await WebBrowser.openBrowserAsync(r.launchUrl);
      await list.refetch();
    } catch (e) {
      toastFailure(toast, t("mobile.verification.startFailed"), e);
    } finally {
      setBusy(null);
    }
  }

  async function askReview(c: VerificationCaseSummary) {
    setBusy(c.id);
    try {
      await appeal.mutateAsync({ caseId: c.id });
      toastSuccess(toast, t("console.verification.appealed"));
    } catch (e) {
      toastFailure(toast, t("mobile.verification.appealFailed"), e);
    } finally {
      setBusy(null);
    }
  }

  return (
    <Screen contentClassName="gap-6" onRefresh={() => list.refetch()}>
      <Text className="px-1 font-body text-base leading-6 text-muted">
        {t("console.verification.mine.notice")}
      </Text>
      <QueryState query={list}>
        {({ items }) =>
          items.length === 0 ? (
            <Text className="px-1 font-body text-sm text-muted">
              {t("mobile.verification.none")}
            </Text>
          ) : (
            <ListGroup className="rounded-md">
              {items.map((c) => {
                const purpose = t.dynamic(`console.verification.purpose.${c.purpose}`, c.purpose);
                const canStart = STARTABLE.includes(c.status) && c.attemptsLeft > 0;
                const action = canStart
                  ? t(
                      c.consented
                        ? "console.verification.continue"
                        : "console.verification.verifyMe",
                    )
                  : c.status === "rejected"
                    ? t("console.verification.appeal")
                    : null;
                return (
                  <ListGroup.Item key={c.id} accessible={false}>
                    <ListGroup.ItemContent>
                      <ListGroup.ItemTitle className="font-body-semibold">
                        {purpose}
                      </ListGroup.ItemTitle>
                      <View className="flex-row pt-1">
                        <Pill
                          label={t.dynamic(`console.verification.status.${c.status}`, c.status)}
                          tone={TONE[c.status] ?? "warning"}
                        />
                      </View>
                    </ListGroup.ItemContent>
                    {action ? (
                      <ListGroup.ItemSuffix>
                        <Button
                          size="sm"
                          variant="secondary"
                          isDisabled={busy !== null}
                          accessibilityLabel={`${purpose}: ${action}`}
                          onPress={() => void (canStart ? verify(c) : askReview(c))}
                        >
                          {busy === c.id ? <ButtonSpinner /> : null}
                          <Button.Label className="font-body-semibold">{action}</Button.Label>
                        </Button>
                      </ListGroup.ItemSuffix>
                    ) : null}
                  </ListGroup.Item>
                );
              })}
            </ListGroup>
          )
        }
      </QueryState>
    </Screen>
  );
}
