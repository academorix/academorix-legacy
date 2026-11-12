import type { ApprovalView } from "@academorix/api";
import { formatMoney } from "@academorix/domain";
import { Button } from "heroui-native";
import { ShieldCheck } from "lucide-react-native";
import { Text, View } from "react-native";

import { ButtonSpinner } from "@/components/ui/button-spinner";
import { Icon } from "@/components/ui/icon";
import { DataNum } from "@/components/ui/typography";
import { time } from "@/lib/format";
import * as Haptics from "@/lib/haptics";
import { useI18n } from "@/lib/i18n";

import { toolKey } from "./blocks-model";

/*
 * The approval card on mobile (docs/standards/ui.md "Assistant answers"): a write the agent wants
 * to make on the person's behalf (book, cancel). Everything on it was built by the server — the
 * title, the lines, the amount (integer minor units, shown with formatMoney) — never by the
 * model, and the token it carries is checked inside the write itself (single use, bound to these
 * arguments and this turn, 15 minutes). Only the person's press on Approve sends the approval
 * (with a confirmation haptic); nothing else in the sheet can.
 */
export function ApprovalCard({
  approval,
  onPress,
}: {
  approval: ApprovalView;
  onPress: (press: "approve" | "deny") => void;
}) {
  const { t } = useI18n();
  const p = approval.preview;
  const sending = approval.pending;
  return (
    <View
      accessibilityState={{ busy: sending !== null }}
      className="gap-3 rounded-md border border-border bg-surface p-4"
    >
      <View className="flex-row items-start gap-2">
        <View className="pt-0.5">
          <Icon as={ShieldCheck} size={18} color="muted" />
        </View>
        <View className="flex-1 gap-0.5">
          <Text className="font-body-semibold text-xs text-muted">
            {t("mobile.ai.approval.label")} · {t(toolKey(approval.tool))}
          </Text>
          <Text accessibilityRole="header" className="font-body-semibold text-base text-foreground">
            {p.title}
          </Text>
        </View>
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
        <Text accessibilityLiveRegion="assertive" className="font-body text-sm text-danger">
          {approval.error}
        </Text>
      ) : null}
      <View className="flex-row flex-wrap gap-2">
        <Button
          size="md"
          isDisabled={sending !== null}
          accessibilityLabel={t("mobile.ai.approval.approveA11y", { title: p.title })}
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
        <Button
          size="md"
          variant="secondary"
          isDisabled={sending !== null}
          accessibilityLabel={t("mobile.ai.approval.cancelA11y", { title: p.title })}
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
    </View>
  );
}
