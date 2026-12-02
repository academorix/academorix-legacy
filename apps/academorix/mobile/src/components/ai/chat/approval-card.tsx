import type { ApprovalView } from "@academorix/api";
import { formatMoney } from "@academorix/domain";
import { Button } from "heroui-native";
import { Text, View } from "react-native";

import { AiPanel } from "@/src/components/ai/ai-panel";
import { AiStatus } from "@/src/components/ui/ai-status";
import { ButtonSpinner } from "@/src/components/ui/button-spinner";
import { DataNum } from "@/src/components/ui/typography";
import { time } from "@/src/functions/format.function";
import * as Haptics from "@/src/functions/haptics.function";
import { useI18n } from "@/src/components/i18n/i18n";

import { toolKey } from "./blocks-model";

/*
 * The approval card on mobile (apps/academorix/docs/src/internal/standards/ui.md "Assistant answers"): a write the agent wants
 * to make on the person's behalf (book, cancel). Everything on it was built by the server — the
 * title, the lines, the amount (integer minor units, shown with formatMoney) — never by the
 * model, and the token it carries is checked inside the write itself (single use, bound to these
 * arguments and this turn, 15 minutes). Only the person's press on Approve sends the approval
 * (with a confirmation haptic); nothing else in the sheet can.
 *
 * Approve / Edit / Cancel (plan ai-full-scope §4): Edit cancels the token (a deny, so it can never
 * be used) and opens the owning flow the server named (`approval.edit.mobile`) for the person to
 * finish there themselves.
 *
 * Accessibility (ACA-2713): each button's spoken label starts with its visible word, then the
 * title; the buttons grow with the text size (`h-auto`, at least 48 pt) instead of clipping; the
 * status chip carries words and an icon; layout is start/end only, so it mirrors in Arabic; money
 * and the expiry time are written in the app's language (`formatMoney`, `time`).
 */
export function ApprovalCard({
  approval,
  onPress,
  onEdit,
}: {
  approval: ApprovalView;
  onPress: (press: "approve" | "deny") => void;
  /** Deny the token, then open `approval.edit.mobile`. */
  onEdit?: (to: string) => void;
}) {
  const { t } = useI18n();
  const p = approval.preview;
  const sending = approval.pending;
  return (
    <AiPanel testID="ai-approval" accessibilityState={{ busy: sending !== null }}>
      <View className="gap-1.5">
        <View className="self-start">
          <AiStatus state="needsApproval" />
        </View>
        <Text className="font-body-semibold text-xs text-muted">
          {t("mobile.ai.approval.label")} · {t(toolKey(approval.tool))}
        </Text>
        <Text accessibilityRole="header" className="font-body-semibold text-base text-foreground">
          {p.title}
        </Text>
      </View>
      {p.lines.length ? (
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
      {p.amount ? (
        <View
          accessible
          accessibilityLabel={`${t("mobile.ai.approval.amount")}: ${formatMoney(p.amount)}`}
          className="flex-row items-baseline justify-between gap-3"
        >
          <Text className="font-body text-sm text-muted">{t("mobile.ai.approval.amount")}</Text>
          <DataNum className="text-xl">{formatMoney(p.amount)}</DataNum>
        </View>
      ) : null}
      <Text className="font-body text-xs text-muted">
        {t("mobile.ai.approval.note")}{" "}
        {t("mobile.ai.approval.expires", { time: time(approval.expiresAt) })}
      </Text>
      {approval.error ? (
        <Text
          accessibilityRole="alert"
          accessibilityLiveRegion="assertive"
          className="font-body text-sm text-danger"
        >
          {approval.error}
        </Text>
      ) : null}
      <View className="flex-row flex-wrap gap-2">
        <Button
          size="md"
          className="h-auto min-h-12 py-2"
          isDisabled={sending !== null}
          accessibilityState={{ disabled: sending !== null, busy: sending === "approve" }}
          accessibilityLabel={t("mobile.ai.approval.approveA11y", { title: p.title })}
          testID="ai-approval-approve"
          onPress={() => {
            void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
            onPress("approve");
          }}
        >
          {sending === "approve" ? <ButtonSpinner /> : null}
          <Button.Label className="font-body-semibold">
            {t("mobile.ai.approval.approve")}
          </Button.Label>
        </Button>
        {approval.edit?.mobile && onEdit ? (
          <Button
            size="md"
            variant="secondary"
            className="h-auto min-h-12 py-2"
            isDisabled={sending !== null}
            accessibilityLabel={t("mobile.ai.approval.editA11y", { title: p.title })}
            testID="ai-approval-edit"
            onPress={() => {
              void Haptics.selectionAsync();
              onEdit(approval.edit!.mobile);
            }}
          >
            <Button.Label className="font-body-semibold">
              {t("mobile.ai.approval.edit")}
            </Button.Label>
          </Button>
        ) : null}
        <Button
          size="md"
          variant="ghost"
          className="h-auto min-h-12 py-2"
          isDisabled={sending !== null}
          accessibilityLabel={t("mobile.ai.approval.cancelA11y", { title: p.title })}
          testID="ai-approval-cancel"
          onPress={() => {
            void Haptics.selectionAsync();
            onPress("deny");
          }}
        >
          <Button.Label className="font-body-semibold">
            {t("mobile.ai.approval.cancel")}
          </Button.Label>
        </Button>
      </View>
    </AiPanel>
  );
}
