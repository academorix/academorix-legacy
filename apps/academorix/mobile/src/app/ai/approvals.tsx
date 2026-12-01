import { isApiError, stableErrorCode, type OutsideApproval } from "@academorix/api";
import {
  useApproveOutsideApproval,
  useConfirmSecondFactor,
  useDeclineOutsideApproval,
  useFlag,
  useOutsideApproval,
  useOutsideApprovals,
} from "@academorix/api/react";
import { formatMoney } from "@academorix/domain";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";
import { useLocalSearchParams } from "expo-router";
import { Button } from "heroui-native";
import { CircleCheck, CircleX, Clock, ShieldAlert, ShieldCheck } from "lucide-react-native";
import { useState } from "react";
import { RefreshControl, ScrollView, Text, View } from "react-native";

import { AiPoster } from "@/src/components/ai/ai-poster";
import { NeedsConnection } from "@/src/components/ai/read-failed";
import { toastFailure } from "@/src/components/commerce/feedback";
import { ButtonSpinner } from "@/src/components/ui/button-spinner";
import { Empty } from "@/src/components/ui/empty";
import { FormField } from "@/src/components/ui/form-field";
import { Icon } from "@/src/components/ui/icon";
import { Rise } from "@/src/components/ui/rise";
import { QueryPending } from "@/src/components/ui/screen";
import { DataNum } from "@/src/components/ui/typography";
import { useIsOnline } from "@/src/functions/connectivity.function";
import { time } from "@/src/functions/format.function";
import * as Haptics from "@/src/functions/haptics.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { memberText } from "@/src/functions/member-text.function";
import { verticalScrollProps } from "@/src/functions/scroll.function";
import { useToast } from "@/src/functions/toast.function";

/*
 * Approvals (ACA-2723, apps/academorix/docs/src/internal/standards/ui.md "Approving an outside assistant's change"; behind
 * `ai.approvals.outside`): the writes an outside assistant the person connected asked to make,
 * waiting on them. The "waiting for your approval" push and inbox item open this sheet with `?id=`:
 * that card first, in any state, pressed as `push`.
 *
 * Everything on a card is the server's (title, lines, amount in integer minor units shown with
 * formatMoney); nothing is the model's. Approve sends the hash of the card shown (an impact haptic,
 * then a success haptic once the server took it). The server decides every press: only the
 * person's own session, never the one that asked, once, within ten minutes; every refusal is the
 * same fixed sentence, shown as it comes. `step_up_required` (the academy's sign-in policy marks
 * writes): the card asks for the authenticator code, confirms it (`useConfirmSecondFactor`) and
 * presses once more.
 */

const toolKey = (tool: string): AcademorixMessageKey =>
  tool === "book_session"
    ? "assistant.outsideApprovals.tool.book_session"
    : tool === "cancel_booking"
      ? "assistant.outsideApprovals.tool.cancel_booking"
      : "assistant.outsideApprovals.tool.other";

const DECIDED: Readonly<Record<OutsideApproval["state"], AcademorixMessageKey | null>> = {
  pending: null,
  approved: "assistant.outsideApprovals.stateApproved",
  declined: "assistant.outsideApprovals.stateDeclined",
  expired: "assistant.outsideApprovals.stateExpired",
};

export default function OutsideApprovalsSheet() {
  const { t } = useI18n();
  const on = useFlag("ai.approvals.outside") === true;
  const params = useLocalSearchParams<{ id?: string }>();
  const openedId = typeof params.id === "string" && params.id ? params.id : null;
  const list = useOutsideApprovals(on);
  const opened = useOutsideApproval(openedId, on);
  const ownSession =
    isApiError(list.error, "permission_denied") || isApiError(opened.error, "permission_denied");
  const gone = !!openedId && isApiError(opened.error, "not_found");
  const first = opened.data?.approval ?? null;
  const cards = [
    ...(first ? [{ approval: first, fromPush: true }] : []),
    ...(list.data?.approvals ?? [])
      .filter((a) => a.id !== first?.id)
      .map((approval) => ({ approval, fromPush: false })),
  ];

  return (
    <ScrollView
      {...verticalScrollProps()}
      contentContainerClassName="gap-6 px-5 pb-10 pt-8"
      refreshControl={
        <RefreshControl
          refreshing={list.isRefetching}
          onRefresh={() => {
            void list.refetch();
            if (openedId) void opened.refetch();
          }}
        />
      }
    >
      <AiPoster
        index={0}
        testID="ai-approvals-poster"
        eyebrow={t("mobile.ai.name")}
        title={t("assistant.outsideApprovals.title")}
        body={t("assistant.outsideApprovals.intro")}
      />
      {!on ? (
        <Empty
          compact
          icon={ShieldCheck}
          testID="ai-approvals-off"
          title={t("assistant.outsideApprovals.unavailable")}
        />
      ) : ownSession ? (
        <Empty
          compact
          icon={ShieldAlert}
          testID="ai-approvals-own-session"
          title={t("assistant.outsideApprovals.title")}
          description={t("assistant.outsideApprovals.ownSession")}
        />
      ) : !list.data ? (
        <QueryPending query={list} rows={2} title={t("assistant.outsideApprovals.title")} />
      ) : (
        <>
          {gone ? (
            <Text
              accessibilityLiveRegion="polite"
              testID="ai-approval-gone"
              className="font-body text-sm text-danger"
            >
              {t("assistant.outsideApprovals.notFound")}
            </Text>
          ) : null}
          {cards.length ? (
            cards.map(({ approval, fromPush }, i) => (
              <Rise key={approval.id} index={1 + i}>
                <ApprovalItem approval={approval} fromPush={fromPush} />
              </Rise>
            ))
          ) : (
            <Empty
              compact
              icon={ShieldCheck}
              testID="ai-approvals-empty"
              title={t("assistant.outsideApprovals.empty")}
              description={t("assistant.outsideApprovals.emptyBody")}
            />
          )}
        </>
      )}
    </ScrollView>
  );
}

function ApprovalItem({ approval, fromPush }: { approval: OutsideApproval; fromPush: boolean }) {
  const { t } = useI18n();
  const { toast } = useToast();
  const online = useIsOnline();
  const approve = useApproveOutsideApproval();
  const decline = useDeclineOutsideApproval();
  const confirm = useConfirmSecondFactor();
  const [stepUp, setStepUp] = useState(false);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const p = approval.preview;
  const hash = approval.previewHash;
  const decided = DECIDED[approval.state];
  const busy = approve.isPending || decline.isPending || confirm.isPending;
  const client = approval.clientName ? memberText(approval.clientName) : null;
  const title = p?.title ?? t(toolKey(approval.tool));
  const via = fromPush ? "push" : "card";

  // The server's own words (a refused press answers the same fixed sentence, whatever failed).
  const refused = (e: unknown) => {
    setError(isApiError(e) ? e.message : t("mobile.feedback.wentWrong"));
    toastFailure(toast, t("assistant.outsideApprovals.failed"), e);
  };

  const press = async () => {
    if (!hash) return;
    setError(null);
    try {
      await approve.mutateAsync({ id: approval.id, previewHash: hash, via });
      setStepUp(false);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      toast.show({ variant: "success", label: t("assistant.outsideApprovals.approved") });
    } catch (e) {
      if (stableErrorCode(e) === "step_up_required") return setStepUp(true);
      refused(e);
    }
  };

  const confirmAndPress = async () => {
    setError(null);
    try {
      await confirm.mutateAsync({ code: code.trim() });
    } catch (e) {
      return refused(e);
    }
    setCode("");
    await press();
  };

  const no = async () => {
    setError(null);
    try {
      await decline.mutateAsync({ id: approval.id, via });
      setStepUp(false);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      toast.show({ variant: "success", label: t("assistant.outsideApprovals.declined") });
    } catch (e) {
      refused(e);
    }
  };

  return (
    <View
      testID={`ai-outside-approval-${approval.id}`}
      accessibilityState={{ busy }}
      className="gap-3 rounded-2xl bg-surface px-4 py-4"
    >
      <View className="flex-row items-start gap-3">
        <View className="size-10 items-center justify-center rounded-xl bg-surface-secondary">
          <Icon as={ShieldCheck} size={20} color="muted" />
        </View>
        <View className="flex-1 gap-1">
          <Text className="font-body-semibold text-xs text-muted">
            {client
              ? t("assistant.outsideApprovals.asks", { client })
              : t("assistant.outsideApprovals.asksUnnamed")}{" "}
            · {t(toolKey(approval.tool))}
          </Text>
          <Text accessibilityRole="header" className="font-body-semibold text-base text-foreground">
            {title}
          </Text>
        </View>
      </View>
      {p?.lines.length ? (
        <View accessibilityRole="list" className="gap-1">
          {p.lines.map((l, i) => (
            <View key={i} className="flex-row gap-2">
              <Text className="font-body text-sm text-muted" importantForAccessibility="no">
                •
              </Text>
              <Text className="flex-1 font-body text-sm text-foreground">{l}</Text>
            </View>
          ))}
        </View>
      ) : null}
      {p?.amount ? (
        <View
          accessible
          accessibilityLabel={`${t("assistant.outsideApprovals.amount")}: ${formatMoney(p.amount)}`}
          className="flex-row items-baseline justify-between gap-3"
        >
          <Text className="font-body text-sm text-muted">
            {t("assistant.outsideApprovals.amount")}
          </Text>
          <DataNum className="text-xl">{formatMoney(p.amount)}</DataNum>
        </View>
      ) : null}
      {decided ? (
        <View
          accessible
          testID={`ai-outside-approval-state-${approval.state}`}
          className="flex-row items-center gap-2"
        >
          <Icon
            as={
              approval.state === "approved"
                ? CircleCheck
                : approval.state === "declined"
                  ? CircleX
                  : Clock
            }
            size={16}
            color={approval.state === "approved" ? "success" : "muted"}
          />
          <Text className="flex-1 font-body text-sm text-foreground">{t(decided)}</Text>
        </View>
      ) : (
        <>
          <Text className="font-body text-xs text-muted">
            {t("assistant.outsideApprovals.note")}{" "}
            {t("assistant.outsideApprovals.expires", { time: time(approval.expiresAt) })}
          </Text>
          {approval.needsStepUp ? (
            <View className="flex-row items-center gap-2">
              <Icon as={ShieldCheck} size={14} color="muted" />
              <Text className="flex-1 font-body text-xs text-muted">
                {t("assistant.outsideApprovals.stepUpHint")}
              </Text>
            </View>
          ) : null}
          {error ? (
            <Text accessibilityLiveRegion="assertive" className="font-body text-sm text-danger">
              {error}
            </Text>
          ) : null}
          {stepUp ? (
            <View className="gap-3 rounded-xl bg-surface-secondary px-3 py-3">
              <Text
                accessibilityRole="header"
                className="font-body-semibold text-sm text-foreground"
              >
                {t("assistant.outsideApprovals.stepUpTitle")}
              </Text>
              <Text className="font-body text-xs text-muted">
                {t("assistant.outsideApprovals.stepUpWhy")}
              </Text>
              <FormField
                ltr
                label={t("assistant.outsideApprovals.stepUpCodeLabel")}
                value={code}
                onChangeText={setCode}
                disabled={busy}
                testID={`ai-outside-approval-code-${approval.id}`}
                accessibilityLabel={t("assistant.outsideApprovals.stepUpCodeLabel")}
                inputProps={{
                  keyboardType: "number-pad",
                  textContentType: "oneTimeCode",
                  autoComplete: "one-time-code",
                  maxLength: 12,
                }}
              />
              <Button
                size="md"
                className="min-h-11 self-start"
                isDisabled={busy || !online || code.trim().length < 6}
                accessibilityLabel={
                  client
                    ? t("assistant.outsideApprovals.stepUpWhat", { client })
                    : t("assistant.outsideApprovals.stepUpWhatUnnamed")
                }
                testID={`ai-outside-approval-confirm-${approval.id}`}
                onPress={() => {
                  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
                  void confirmAndPress();
                }}
              >
                {confirm.isPending || approve.isPending ? <ButtonSpinner /> : null}
                <Button.Label className="font-body-semibold">
                  {t("assistant.outsideApprovals.stepUpConfirm")}
                </Button.Label>
              </Button>
            </View>
          ) : null}
          <View className="flex-row flex-wrap gap-2">
            {stepUp ? null : (
              <Button
                size="md"
                className="min-h-11"
                isDisabled={busy || !hash || !online}
                accessibilityLabel={t("assistant.outsideApprovals.approveA11y", { title })}
                testID={`ai-outside-approval-approve-${approval.id}`}
                onPress={() => {
                  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
                  void press();
                }}
              >
                {approve.isPending ? <ButtonSpinner /> : null}
                <Button.Label className="font-body-semibold">
                  {t("assistant.outsideApprovals.approve")}
                </Button.Label>
              </Button>
            )}
            <Button
              size="md"
              variant="secondary"
              className="min-h-11"
              isDisabled={busy || !online}
              accessibilityLabel={t("assistant.outsideApprovals.declineA11y", { title })}
              testID={`ai-outside-approval-decline-${approval.id}`}
              onPress={() => {
                void Haptics.selectionAsync();
                void no();
              }}
            >
              {decline.isPending ? <ButtonSpinner /> : null}
              <Button.Label className="font-body-semibold">
                {t("assistant.outsideApprovals.decline")}
              </Button.Label>
            </Button>
          </View>
          {!online ? (
            <NeedsConnection testID={`ai-outside-approval-offline-${approval.id}`} />
          ) : null}
        </>
      )}
    </View>
  );
}
