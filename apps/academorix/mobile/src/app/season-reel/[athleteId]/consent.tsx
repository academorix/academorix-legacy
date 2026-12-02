import { useAgreeSeasonReel, useSeasonReel } from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import { pendingReviewLine } from "@academorix/i18n";
import { router, useLocalSearchParams } from "expo-router";
import { Button } from "heroui-native";
import { Check, X } from "lucide-react-native";
import { useState } from "react";
import { Text, View } from "react-native";

import { toastFailure } from "@/src/components/commerce/feedback";
import { ButtonSpinner } from "@/src/components/ui/button-spinner";
import { CheckField } from "@/src/components/ui/check-field";
import { Icon } from "@/src/components/ui/icon";
import { QueryState, Screen } from "@/src/components/ui/screen";
import { Card } from "@/src/components/ui/section";
import { SheetHeader } from "@/src/components/ui/sheet-header";
import { Eyebrow, Title } from "@/src/components/ui/typography";
import { useIsOnline } from "@/src/functions/connectivity.function";
import * as Haptics from "@/src/functions/haptics.function";
import { useI18n, useTn } from "@/src/components/i18n/i18n";
import { useToast } from "@/src/functions/toast.function";

/**
 * "Before we make it" (board frame 2, a form sheet): what goes into the reel and what stays out,
 * then the guardian's agreement. The agreement names the words' version the server gave
 * (`consent.textVersion`), so a change of words is asked again; it is recorded with the guardian's
 * name and the time. Only a guardian (or the adult athlete) gets here: the server refuses anyone
 * else. Agreeing makes the reel at once; the screen behind shows "Making the reel" meanwhile.
 * Where nobody has signed off the translation of these words, they read in the approved English
 * with the "translation pending review" line (ACA-2987).
 */
export default function SeasonReelConsentSheet() {
  const { t } = useI18n();
  const tn = useTn();
  const { athleteId } = useLocalSearchParams<{ athleteId: Id<"athlete"> }>();
  const q = useSeasonReel(athleteId ?? null);
  const agree = useAgreeSeasonReel();
  const { toast } = useToast();
  const online = useIsOnline();
  const [checked, setChecked] = useState(false);
  const pending = pendingReviewLine(t, [
    "mobile.seasonReel.consent.agree",
    "mobile.seasonReel.consent.recorded",
  ]);
  return (
    <QueryState query={q} title={t("mobile.seasonReel.title")}>
      {(s) => {
        const name = s.firstName;
        const submit = () => {
          if (!checked || agree.isPending || !online) return;
          agree.mutate(
            { athleteId: s.athleteId, textVersion: s.consent.textVersion },
            {
              onSuccess: () => {
                void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                router.back();
              },
              onError: (e) => toastFailure(toast, t("mobile.seasonReel.consent.failed"), e),
            },
          );
        };
        return (
          <Screen>
            <SheetHeader title={tn("mobile.seasonReel.consent.sheetTitle")} />
            <View className="gap-1">
              <Eyebrow>{tn("mobile.seasonReel.consent.eyebrow")}</Eyebrow>
              <Title>{tn("mobile.seasonReel.consent.title", { name })}</Title>
              {pending ? (
                <Text testID="seasonReel.consent.pending" className="font-body text-xs text-muted">
                  {pending}
                </Text>
              ) : null}
            </View>
            <Card className="gap-3">
              <Text className="font-body-semibold text-sm text-foreground">
                {tn("mobile.seasonReel.consent.inTitle")}
              </Text>
              {(
                [
                  ["mobile.seasonReel.consent.inSessions", { name }],
                  ["mobile.seasonReel.consent.inAwards"],
                  ["mobile.seasonReel.consent.inMoments"],
                  ["mobile.seasonReel.consent.inHighlights"],
                ] as const
              ).map(([key, values]) => (
                <View key={key} className="flex-row items-start gap-2">
                  <Icon as={Check} size={16} color="success" />
                  <Text className="flex-1 font-body text-sm text-foreground">
                    {tn(key, values)}
                  </Text>
                </View>
              ))}
            </Card>
            <Card className="gap-3">
              <Text className="font-body-semibold text-sm text-foreground">
                {tn("mobile.seasonReel.consent.outTitle")}
              </Text>
              {(
                [
                  ["mobile.seasonReel.consent.outPhoto", { name }],
                  ["mobile.seasonReel.consent.outName"],
                  ["mobile.seasonReel.consent.outAi"],
                ] as const
              ).map(([key, values]) => (
                <View key={key} className="flex-row items-start gap-2">
                  <Icon as={X} size={16} color="muted" />
                  <Text className="flex-1 font-body text-sm text-foreground">
                    {tn(key, values)}
                  </Text>
                </View>
              ))}
            </Card>
            <CheckField
              testID="seasonReel.consent.check"
              checked={checked}
              onCheckedChange={setChecked}
              accessibilityLabel={t("mobile.seasonReel.consent.agree", { name })}
            >
              <Text className="flex-1 font-body text-sm text-foreground">
                {tn("mobile.seasonReel.consent.agree", { name })}
              </Text>
            </CheckField>
            <Button
              testID="seasonReel.consent.submit"
              isDisabled={!checked || agree.isPending || !online}
              onPress={submit}
              accessibilityLabel={t("mobile.seasonReel.consent.submit")}
            >
              {agree.isPending ? <ButtonSpinner /> : null}
              <Button.Label className="font-body-semibold">
                {tn("mobile.seasonReel.consent.submit")}
              </Button.Label>
            </Button>
            <Text className="font-body text-xs text-muted">
              {tn("mobile.seasonReel.consent.recorded", { name })}
            </Text>
            {!online ? (
              <Text accessibilityLiveRegion="polite" className="font-body text-xs text-muted">
                {t("mobile.offline.needsConnection")}
              </Text>
            ) : null}
          </Screen>
        );
      }}
    </QueryState>
  );
}
