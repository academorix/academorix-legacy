import { useTrack } from "@academorix/analytics/native";
import { useReportContent } from "@academorix/api/react";
import { communityReportReasonsFor, type CommunityReportReason } from "@academorix/domain";
import { router, useLocalSearchParams } from "expo-router";
import { Button, Radio, RadioGroup } from "heroui-native";
import { useState } from "react";
import { ScrollView, Text, View } from "react-native";

import { ModerationContact } from "@/src/components/community/contact";
import { REASON_HELP, REASON_TEXT } from "@/src/components/community/labels";
import { toastFailure } from "@/src/components/commerce/feedback";
import { BusyButton } from "@/src/components/ui/busy-button";
import { SuccessTick } from "@/src/components/ui/success-tick";
import { Title } from "@/src/components/ui/typography";
import { useIsOnline } from "@/src/functions/connectivity.function";
import * as Haptics from "@/src/functions/haptics.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { verticalScrollProps } from "@/src/functions/scroll.function";
import { useToast } from "@/src/functions/toast.function";
import { FormField } from "@/src/components/ui/form-field";

/*
 * Report a post, story, comment or live session. The reporter is never named to anyone, the item
 * is hidden from them at once, and a child-safety report hides it for everyone and reaches the
 * safeguarding lead. "A child without a photo yes" (ACA-3280) hides it for everyone while the
 * academy checks the consent: the server decides both, this sheet only says so. That reason is
 * offered only for a post or story with a picture (`picture=1` from the opener), as the server
 * accepts it, and the thank-you line follows the server's `held`.
 */
export default function ReportSheet() {
  const { t } = useI18n();
  const { toast } = useToast();
  const track = useTrack();
  const { targetType, targetId, kind, picture } = useLocalSearchParams<{
    targetType: "post" | "comment" | "live";
    targetId: string;
    kind?: "post" | "story" | "comment" | "live";
    /** "1" when the item has a photo or clip of its own, or shares one. */
    picture?: string;
  }>();
  const reasons = communityReportReasonsFor({ targetType, hasPicture: picture === "1" });
  const report = useReportContent();
  const online = useIsOnline();
  const [reason, setReason] = useState<CommunityReportReason | null>(null);
  const [note, setNote] = useState("");
  const [done, setDone] = useState<string | null>(null);
  const needsNote = reason === "other";
  const ready = !!reason && (!needsNote || note.trim().length > 0);

  const submit = () => {
    if (!reason) return;
    report
      .mutateAsync({
        targetType,
        targetId,
        reason,
        ...(note.trim() ? { note: note.trim() } : {}),
      })
      .then((r) => {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
        track("community_reported", { target: kind ?? targetType, reason });
        // The server's sentence is English only: say the same thing in the member's language.
        setDone(
          t(
            reason === "child_safety"
              ? "mobile.community.report.doneSafety"
              : reason === "no_photo_consent"
                ? r.held
                  ? "mobile.community.report.doneConsent"
                  : "mobile.community.report.doneConsentChecking"
                : "mobile.community.report.doneOther",
          ),
        );
      })
      .catch((e: unknown) => {
        toastFailure(toast, t("mobile.community.report.failed"), e);
      });
  };

  return (
    <ScrollView
      {...verticalScrollProps()}
      keyboardShouldPersistTaps="handled"
      contentContainerClassName="gap-4 px-5 pb-10 pt-6"
    >
      <Title>{t("mobile.community.report.title")}</Title>
      {done ? (
        <>
          <View
            testID="community.report.done"
            className="items-start gap-3 rounded-lg border border-border bg-surface p-4"
            accessibilityRole="alert"
          >
            <SuccessTick size={48} label={t("mobile.community.report.sent")} />
            <Text className="font-body-semibold text-base text-foreground">
              {t("mobile.community.report.sent")}
            </Text>
            <Text className="font-body text-sm text-foreground">{done}</Text>
          </View>
          <ModerationContact />
          <Button size="lg" testID="community.report.close" onPress={() => router.back()}>
            <Button.Label className="font-body-semibold">{t("mobile.community.done")}</Button.Label>
          </Button>
        </>
      ) : (
        <>
          <Text className="font-body text-sm text-muted">{t("mobile.community.report.intro")}</Text>
          <RadioGroup
            className="gap-0 overflow-hidden rounded-lg border border-border bg-surface"
            value={reason ?? undefined}
            onValueChange={(v) => {
              const next = reasons.find((r) => r === v);
              if (!next) return;
              void Haptics.selectionAsync();
              setReason(next);
            }}
          >
            {reasons.map((r, i) => (
              <RadioGroup.Item
                key={r}
                testID={`community.report.reason.${r}`}
                value={r}
                hitSlop={0}
                accessibilityLabel={`${t(REASON_TEXT[r])}. ${t(REASON_HELP[r])}`}
                className={`min-h-14 justify-start px-4 py-3 ${i ? "border-t border-border" : ""}`}
              >
                <Radio />
                <View className="flex-1 gap-0.5">
                  <Text className="font-body-semibold text-base text-foreground">
                    {t(REASON_TEXT[r])}
                  </Text>
                  <Text className="font-body text-sm text-muted">{t(REASON_HELP[r])}</Text>
                </View>
              </RadioGroup.Item>
            ))}
          </RadioGroup>
          <FormField
            label={t("mobile.community.report.noteLabel")}
            hideLabel
            required={needsNote}
            multiline
            rows={3}
            testID="community.report.note"
            value={note}
            onChangeText={setNote}
            placeholder={
              needsNote
                ? t("mobile.community.report.noteRequired")
                : t("mobile.community.report.noteOptional")
            }
            inputClassName="font-body"
            inputProps={{ maxLength: 500 }}
          />
          <ModerationContact />
          <BusyButton
            busy={report.isPending}
            size="lg"
            isDisabled={!ready || report.isPending || !online}
            testID="community.report.submit"
            accessibilityLabel={t("mobile.community.report.submit")}
            onPress={submit}
          >
            <Button.Label className="font-body-semibold">
              {t("mobile.community.report.submit")}
            </Button.Label>
          </BusyButton>
          {!online ? (
            <Text testID="community.report.offline" className="px-1 font-body text-sm text-muted">
              {t("mobile.community.state.reportNeedsConnection")}
            </Text>
          ) : null}
        </>
      )}
    </ScrollView>
  );
}
