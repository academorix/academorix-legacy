import { useTrack } from "@academorix/analytics/native";
import { useReportContent } from "@academorix/api/react";
import { COMMUNITY_REPORT_REASONS, type CommunityReportReason } from "@academorix/domain";
import { router, useLocalSearchParams } from "expo-router";
import { Button } from "heroui-native";
import { Check } from "lucide-react-native";
import { useState } from "react";
import { ScrollView, Text, View } from "react-native";

import { ModerationContact } from "@/components/community/contact";
import { REASON_HELP, REASON_TEXT } from "@/components/community/labels";
import { errorText } from "@/components/safety/labels";
import { ButtonSpinner } from "@/components/ui/button-spinner";
import { Icon } from "@/components/ui/icon";
import { PressableScale } from "@/components/ui/press";
import { SuccessTick } from "@/components/ui/success-tick";
import { Title } from "@/components/ui/typography";
import { useIsOnline } from "@/lib/connectivity";
import * as Haptics from "@/lib/haptics";
import { useI18n } from "@/lib/i18n";
import { verticalScrollProps } from "@/lib/scroll";
import { useToast } from "@/lib/toast";
import { FormField } from "@/components/ui/form-field";

/*
 * Report a post, story, comment or live session. The reporter is never named to anyone, the item
 * is hidden from them at once, and a child-safety report hides it for everyone and reaches the
 * safeguarding lead.
 */
export default function ReportSheet() {
  const { t } = useI18n();
  const { toast } = useToast();
  const track = useTrack();
  const { targetType, targetId, kind } = useLocalSearchParams<{
    targetType: "post" | "comment" | "live";
    targetId: string;
    kind?: "post" | "story" | "comment" | "live";
  }>();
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
      .then(() => {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
        track("community_reported", { target: kind ?? targetType, reason });
        // The server's sentence is English only: say the same thing in the member's language.
        setDone(
          t(
            reason === "child_safety"
              ? "mobile.community.report.doneSafety"
              : "mobile.community.report.doneOther",
          ),
        );
      })
      .catch((e: unknown) => {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        toast.show({
          variant: "danger",
          label: t("mobile.community.report.failed"),
          description: errorText(t, e),
        });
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
            className="items-start gap-3 rounded-lg bg-surface-secondary p-4"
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
          <View className="overflow-hidden rounded-lg border border-border bg-surface">
            {COMMUNITY_REPORT_REASONS.map((r, i) => {
              const on = reason === r;
              return (
                <PressableScale
                  key={r}
                  testID={`community.report.reason.${r}`}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: on }}
                  accessibilityLabel={`${t(REASON_TEXT[r])}. ${t(REASON_HELP[r])}`}
                  onPress={() => {
                    void Haptics.selectionAsync();
                    setReason(r);
                  }}
                  className={`min-h-14 flex-row items-center gap-3 px-4 py-3 ${i ? "border-t border-border" : ""}`}
                >
                  <View className="flex-1 gap-0.5">
                    <Text className="font-body-semibold text-base text-foreground">
                      {t(REASON_TEXT[r])}
                    </Text>
                    <Text className="font-body text-sm text-muted">{t(REASON_HELP[r])}</Text>
                  </View>
                  {on ? <Icon as={Check} size={20} /> : null}
                </PressableScale>
              );
            })}
          </View>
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
          <Button
            size="lg"
            variant="danger"
            isDisabled={!ready || report.isPending || !online}
            testID="community.report.submit"
            accessibilityLabel={t("mobile.community.report.submit")}
            onPress={submit}
          >
            {report.isPending ? <ButtonSpinner /> : null}
            <Button.Label className="font-body-semibold">
              {t("mobile.community.report.submit")}
            </Button.Label>
          </Button>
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
