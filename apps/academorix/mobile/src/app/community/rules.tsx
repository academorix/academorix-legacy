import { useAcceptCommunityRules, useCommunityHome } from "@academorix/api/react";
import { router } from "expo-router";
import { Button } from "heroui-native";
import { Clock } from "lucide-react-native";
import { Text, View, ScrollView } from "react-native";

import { ModerationContact } from "@/src/components/community/contact";
import { toastFailure } from "@/src/components/commerce/feedback";
import { ButtonSpinner } from "@/src/components/ui/button-spinner";
import { Notice } from "@/src/components/ui/notice";
import { Rise } from "@/src/components/ui/rise";
import { QueryState } from "@/src/components/ui/screen";
import { ToneGlow } from "@/src/components/ui/tone-glow";
import { Title } from "@/src/components/ui/typography";
import { useIsOnline } from "@/src/functions/connectivity.function";
import * as Haptics from "@/src/functions/haptics.function";
import { useI18n, useTn } from "@/src/components/i18n/i18n";
import { verticalScrollProps } from "@/src/functions/scroll.function";
import { useToast } from "@/src/functions/toast.function";

import type { AcademorixMessageKey } from "@/src/types/message.type";

const RULES: readonly AcademorixMessageKey[] = [
  "mobile.community.rules.kind",
  "mobile.community.rules.consent",
  "mobile.community.rules.noPrivate",
  "mobile.community.rules.report",
  "mobile.community.rules.moderators",
];

/** The community rules, shown before a member's first post or comment. */
export default function RulesSheet() {
  const { t } = useI18n();
  const tn = useTn();
  const { toast } = useToast();
  const home = useCommunityHome();
  const accept = useAcceptCommunityRules();
  const online = useIsOnline();
  return (
    <ScrollView {...verticalScrollProps()} contentContainerClassName="gap-4 px-5 pb-10 pt-6">
      {/* A flow's first screen opens on the tone pool: the academy's own accent, these are not a team's rules. */}
      <ToneGlow testID="community.rules.glow" height={220} />
      <Title>{tn("mobile.community.rules.title")}</Title>
      <QueryState query={home} title={t("mobile.queryState.title.community")}>
        {(h) => (
          <View className="gap-4">
            <Text className="font-body text-sm text-muted">
              {tn("mobile.community.rules.intro")}
            </Text>
            <View className="gap-3">
              {RULES.map((k, i) => (
                <Rise key={k} index={i}>
                  <View
                    testID={`community.rules.rule.${i + 1}`}
                    className="min-h-14 flex-row items-center gap-3 rounded-lg border border-border bg-surface p-3"
                  >
                    <View className="size-9 items-center justify-center rounded-full bg-accent-soft">
                      <Text className="font-body-bold text-base text-foreground">{i + 1}</Text>
                    </View>
                    <Text className="flex-1 font-body text-base text-foreground">{tn(k)}</Text>
                  </View>
                </Rise>
              ))}
            </View>
            {/* Only where the server really holds a minor's posts (postsHeld): never a promise it does not keep. */}
            {h.minor && h.postsHeld ? (
              <Notice
                tone="warning"
                icon={Clock}
                compact
                bordered={false}
                role="none"
                testID="community.rules.minor"
              >
                {t("mobile.community.hold.minor_author")}
              </Notice>
            ) : null}
            <ModerationContact />
            <Button
              size="lg"
              isDisabled={accept.isPending || !online}
              testID="community.rules.accept"
              accessibilityLabel={t("mobile.community.rules.accept")}
              onPress={() =>
                accept
                  .mutateAsync({ version: h.rulesVersion })
                  .then(() => {
                    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                    router.back();
                  })
                  .catch((e: unknown) => {
                    toastFailure(toast, t("mobile.feedback.wentWrong"), e);
                  })
              }
            >
              {accept.isPending ? <ButtonSpinner /> : null}
              <Button.Label className="font-body-semibold">
                {tn("mobile.community.rules.accept")}
              </Button.Label>
            </Button>
            {!online ? (
              <Text testID="community.rules.offline" className="px-1 font-body text-sm text-muted">
                {t("mobile.offline.needsConnection")}
              </Text>
            ) : null}
            <Button variant="ghost" testID="community.rules.notNow" onPress={() => router.back()}>
              <Button.Label className="font-body-semibold">
                {t("mobile.community.notNow")}
              </Button.Label>
            </Button>
          </View>
        )}
      </QueryState>
    </ScrollView>
  );
}
