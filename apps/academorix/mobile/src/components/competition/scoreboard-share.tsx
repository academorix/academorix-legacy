import type { ScoreboardLink } from "@academorix/api";
import {
  useCreateScoreboardLink,
  useFlag,
  useRevokeScoreboardLink,
  useScoreboardLinks,
} from "@academorix/api/react";
import { Button } from "heroui-native";
import { Share as ShareIcon } from "lucide-react-native";
import { useState } from "react";
import { Alert, Share, Text, View } from "react-native";

import { toastFailure, toastSuccess } from "@/src/components/commerce/feedback";
import { ButtonSpinner } from "@/src/components/ui/button-spinner";
import { Icon } from "@/src/components/ui/icon";
import { Card, Section } from "@/src/components/ui/section";
import { SwitchRow } from "@/src/components/ui/switch-row";
import { useIsOnline } from "@/src/functions/connectivity.function";
import { time } from "@/src/functions/format.function";
import * as Haptics from "@/src/functions/haptics.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { useToast } from "@/src/functions/toast.function";

/**
 * The live score link (L-C1, ACA-1452; board competitions-canvas `MatchDayFamilies`, the family
 * scoreboard): a coach or scorer shares a public link to the match's counts. Whoever opens it sees
 * the score and the team names, never a child's name; the other club only when chosen here. The
 * server decides who may share (`canShare`) and answers not_found while `match.scoreboardLink` is
 * off: this block then stays hidden. Stopping a link asks first (it reaches everyone who has it).
 */
export function ScoreboardShare({ fixtureId }: { fixtureId: string }) {
  const { t, locale } = useI18n();
  const { toast } = useToast();
  const online = useIsOnline();
  const on = useFlag("match.scoreboardLink") === true;
  const q = useScoreboardLinks(fixtureId, on);
  const create = useCreateScoreboardLink();
  const revoke = useRevokeScoreboardLink();
  const [showOpponent, setShowOpponent] = useState(false);
  if (!on || !q.data?.canShare) return null;
  const pageLocale = locale === "ar" ? "ar" : locale === "ru" ? "ru" : "en";

  const share = async () => {
    if (create.isPending || !online) return;
    try {
      const made = await create.mutateAsync({ fixtureId, showOpponent, locale: pageLocale });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      await Share.share({
        message: t("mobile.match.scoreboardLink.message", { url: made.url }),
        url: made.url,
      });
    } catch (e) {
      toastFailure(toast, t("mobile.match.scoreboardLink.failed"), e);
    }
  };

  const stop = (l: ScoreboardLink) =>
    Alert.alert(
      t("mobile.match.scoreboardLink.stopTitle"),
      t("mobile.match.scoreboardLink.stopBody"),
      [
        { text: t("mobile.match.scoreboardLink.keep"), style: "cancel" },
        {
          text: t("mobile.match.scoreboardLink.stop"),
          style: "destructive",
          onPress: () =>
            revoke.mutate(
              { id: l.id },
              {
                onSuccess: () => {
                  void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                  toastSuccess(toast, t("mobile.match.scoreboardLink.stopped"));
                },
                onError: (e) => toastFailure(toast, t("mobile.match.scoreboardLink.failed"), e),
              },
            ),
        },
      ],
    );

  return (
    <Section title={t("mobile.match.scoreboardLink.title")} pictogram="programme-team">
      <Card className="gap-3">
        <Text className="font-body text-sm text-muted">
          {t("mobile.match.scoreboardLink.body")}
        </Text>
        <SwitchRow
          variant="plain"
          switchTestID="match.scoreboardLink.opponent"
          title={t("mobile.match.scoreboardLink.showOpponent")}
          description={t("mobile.match.scoreboardLink.showOpponentHint")}
          selected={showOpponent}
          accessibilityLabel={t("mobile.match.scoreboardLink.showOpponent")}
          titleClassName="font-body-semibold text-base text-foreground"
          descriptionClassName="font-body text-sm text-muted"
          onSelectedChange={setShowOpponent}
        />
        <Button
          testID="match.scoreboardLink.share"
          variant="secondary"
          className="self-start"
          isDisabled={create.isPending || !online}
          onPress={() => void share()}
          accessibilityLabel={t("mobile.match.scoreboardLink.share")}
        >
          {create.isPending ? <ButtonSpinner /> : <Icon as={ShareIcon} size={16} />}
          <Button.Label className="font-body-semibold">
            {t("mobile.match.scoreboardLink.share")}
          </Button.Label>
        </Button>
        {!online ? (
          <Text accessibilityLiveRegion="polite" className="font-body text-xs text-muted">
            {t("mobile.offline.needsConnection")}
          </Text>
        ) : null}
        {q.data.links.map((l) => (
          <View
            key={l.id}
            testID={`match.scoreboardLink.row.${l.id}`}
            className="flex-row items-center gap-3 border-t border-border pt-3"
          >
            <View className="flex-1 gap-0.5">
              <Text className="font-body-semibold text-sm text-foreground">
                {t("mobile.match.scoreboardLink.live", { time: time(l.createdAt) })}
              </Text>
              <Text className="font-body text-xs text-muted">
                {t("mobile.match.scoreboardLink.until", { time: time(l.expiresAt) })}
                {l.showOpponent ? ` · ${t("mobile.match.scoreboardLink.withOpponent")}` : ""}
              </Text>
            </View>
            <Button
              testID={`match.scoreboardLink.stop.${l.id}`}
              variant="ghost"
              size="sm"
              isDisabled={revoke.isPending || !online}
              onPress={() => stop(l)}
              accessibilityLabel={t("mobile.match.scoreboardLink.stopA11y", {
                time: time(l.createdAt),
              })}
            >
              <Button.Label className="font-body-semibold text-danger">
                {t("mobile.match.scoreboardLink.stop")}
              </Button.Label>
            </Button>
          </View>
        ))}
      </Card>
    </Section>
  );
}
