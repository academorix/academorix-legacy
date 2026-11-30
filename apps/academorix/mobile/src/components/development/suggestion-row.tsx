import { isolate } from "@academorix/i18n";
import { ArrowRight, Check, TrendingDown, TrendingUp, X } from "lucide-react-native";
import { Button } from "heroui-native";
import { useState } from "react";
import { Text, View } from "react-native";

import { ButtonSpinner } from "@/src/components/ui/button-spinner";
import { Icon } from "@/src/components/ui/icon";
import { Pill } from "@/src/components/ui/pill";
import { PressableScale } from "@/src/components/ui/press";
import { StripeRow } from "@/src/components/ui/stripe-row";
import { DataNum } from "@/src/components/ui/typography";
import { useIsOnline } from "@/src/functions/connectivity.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { memberText } from "@/src/functions/member-text.function";
import { programmeOf } from "@/src/functions/programme.function";
import { FormField } from "@/src/components/ui/form-field";

/** What a suggestion row can be doing: waiting for the coach, or already decided. */
export type SuggestionState = "pending" | "approved" | "rejected";

export interface SuggestionRowProps {
  /** A stable id for the test ids (`suggestion.<id>.approve`). */
  id: string;
  /** The sport of the athlete: the programme stripe on the row. */
  sportKey?: string | undefined;
  /** The card attribute the suggestion moves ("Pace"). */
  attributeLabel: string;
  /** The current rating; null when the card has none yet. */
  from: number | null;
  /** The suggested rating. */
  to: number;
  /** The server's plain-language basis for the suggestion. */
  basis: string;
  /** Where it came from ("Footbar tracker", "Test result"). */
  sourceLabel: string;
  /** Team lists lead with who it is about; the assessment of one athlete leaves it out. */
  who?: string | undefined;
  /** The athlete, for the spoken names of the buttons. */
  athleteName: string;
  state: SuggestionState;
  /** The server says the viewer may decide it (`canDecide`). */
  canDecide: boolean;
  /** A decision for this row is being sent. */
  busy: boolean;
  onApprove?: (() => void) | undefined;
  /** Rejecting needs a short reason (the server refuses it without one): it arrives here. */
  onReject?: ((note: string) => void) | undefined;
  /** An approved suggestion that may be put into the open assessment (never saved by itself). */
  onApply?: (() => void) | undefined;
  /** It already sits in the open assessment. */
  applied?: boolean | undefined;
  /** A short line under an approved row (where it will be applied when there is nothing to tap). */
  footnote?: string | undefined;
}

/**
 * One card suggestion (a tracker reading or a test result that would move a rating): a stripe row
 * in the athlete's programme with the attribute, the move from the current rating to the suggested
 * one (an arrow and a signed number, so the direction is never only a colour), and the basis. A
 * suggestion stays a suggestion: only the coach's own Approve moves it on, and an approved tracker
 * suggestion still reaches the card only when the assessment it is added to is saved.
 */
export function SuggestionRow({
  id,
  sportKey,
  attributeLabel,
  from,
  to,
  basis,
  sourceLabel,
  who,
  athleteName,
  state,
  canDecide,
  busy,
  onApprove,
  onReject,
  onApply,
  applied = false,
  footnote,
}: SuggestionRowProps) {
  const { t } = useI18n();
  const online = useIsOnline();
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");
  const delta = from === null ? 0 : to - from;
  const deltaText = delta === 0 ? null : isolate(`${delta > 0 ? "+" : "-"}${Math.abs(delta)}`);
  const status =
    state === "pending"
      ? t("mobile.coachDev.suggest.waiting")
      : state === "approved"
        ? t("mobile.coachDev.suggest.approved")
        : t("mobile.coachDev.suggest.rejected");
  const name = athleteName;
  const showApprove = state === "pending" && canDecide && onApprove;
  const showApply = state === "approved" && onApply;

  return (
    <StripeRow
      testID={`suggestion.${id}`}
      programme={sportKey ? programmeOf(sportKey) : undefined}
      title={attributeLabel}
      subtitle={memberText([who, sourceLabel].filter(Boolean).join(" · "))}
      subtitleLines={2}
      trailing={
        <View
          accessible
          accessibilityLabel={
            from === null
              ? t("mobile.coachDev.suggest.toA11y", { to })
              : t("mobile.coachDev.suggest.moveA11y", { from, to })
          }
          className="items-end gap-1"
        >
          <View className="flex-row items-center gap-1.5">
            <DataNum className="text-base text-muted">{from === null ? "-" : String(from)}</DataNum>
            <Icon as={ArrowRight} mirror size={14} color="muted" />
            <DataNum className="text-xl">{String(to)}</DataNum>
          </View>
          {deltaText ? (
            <Pill
              rowHeight
              label={deltaText}
              tone={delta > 0 ? "success" : "neutral"}
              icon={delta > 0 ? TrendingUp : TrendingDown}
            />
          ) : null}
        </View>
      }
    >
      <Text className="font-body text-sm text-foreground">{basis}</Text>
      {state !== "pending" ? (
        <View className="flex-row flex-wrap items-center gap-2">
          <Pill
            rowHeight
            label={status}
            tone={state === "approved" ? "success" : "neutral"}
            icon={state === "approved" ? Check : X}
          />
          {applied ? (
            <Pill rowHeight label={t("mobile.coachDev.suggest.applied")} tone="accent" />
          ) : null}
        </View>
      ) : null}
      {state === "approved" && footnote ? (
        <Text className="font-body text-xs text-muted">{footnote}</Text>
      ) : null}
      {showApprove ? (
        <View className="flex-row gap-2">
          <PressableScale
            testID={`suggestion.${id}.approve`}
            accessibilityRole="button"
            accessibilityLabel={t("mobile.coachDev.suggest.approveA11y", {
              attribute: attributeLabel,
              name,
            })}
            disabled={busy || !online}
            onPress={onApprove}
            className="min-h-11 flex-1 flex-row items-center justify-center gap-2 rounded-lg border border-border bg-surface-secondary px-3"
          >
            {busy ? <ButtonSpinner /> : <Icon as={Check} size={16} />}
            <Text className="font-body-semibold text-sm text-foreground">
              {t("mobile.coachDev.suggest.approve")}
            </Text>
          </PressableScale>
          {onReject ? (
            <PressableScale
              testID={`suggestion.${id}.reject`}
              accessibilityRole="button"
              accessibilityLabel={t("mobile.coachDev.suggest.rejectA11y", {
                attribute: attributeLabel,
                name,
              })}
              disabled={busy || !online}
              onPress={() => setRejecting(true)}
              className="min-h-11 flex-1 flex-row items-center justify-center gap-2 rounded-lg border border-border bg-surface px-3"
            >
              <Icon as={X} size={16} color="muted" />
              <Text className="font-body-semibold text-sm text-foreground">
                {t("mobile.coachDev.suggest.reject")}
              </Text>
            </PressableScale>
          ) : null}
        </View>
      ) : null}
      {showApprove && onReject && rejecting ? (
        <View className="gap-2" testID={`suggestion.${id}.rejectForm`}>
          <FormField
            label={t("mobile.coachDev.suggest.rejectWhy")}
            labelClassName="font-body-semibold"
            required
            multiline
            rows={2}
            testID={`suggestion.${id}.rejectReason`}
            value={reason}
            onChangeText={setReason}
            placeholder={t("mobile.coachDev.suggest.rejectPlaceholder")}
            inputClassName="font-body"
            inputProps={{ maxLength: 300 }}
          />
          <View className="flex-row gap-2">
            <Button
              testID={`suggestion.${id}.rejectConfirm`}
              variant="secondary"
              className="min-h-11 flex-1"
              isDisabled={busy || !online || reason.trim().length === 0}
              onPress={() => onReject(reason.trim())}
            >
              <Button.Label className="font-body-semibold">
                {t("mobile.coachDev.suggest.reject")}
              </Button.Label>
            </Button>
            <Button
              testID={`suggestion.${id}.rejectCancel`}
              variant="secondary"
              className="min-h-11 flex-1"
              isDisabled={busy}
              onPress={() => {
                setRejecting(false);
                setReason("");
              }}
            >
              <Button.Label className="font-body-semibold">{t("common.cancel")}</Button.Label>
            </Button>
          </View>
        </View>
      ) : null}
      {showApply ? (
        <PressableScale
          testID={`suggestion.${id}.apply`}
          accessibilityRole="button"
          accessibilityLabel={t("mobile.coachDev.suggest.applyA11y", {
            attribute: attributeLabel,
            to,
          })}
          accessibilityState={{ selected: applied }}
          disabled={applied}
          onPress={onApply}
          className="min-h-11 flex-row items-center justify-center gap-2 self-start rounded-lg border border-border bg-surface-secondary px-4"
        >
          {applied ? <Icon as={Check} size={16} /> : null}
          <Text className="font-body-semibold text-sm text-foreground">
            {applied ? t("mobile.coachDev.suggest.applied") : t("mobile.coachDev.suggest.apply")}
          </Text>
        </PressableScale>
      ) : null}
    </StripeRow>
  );
}
