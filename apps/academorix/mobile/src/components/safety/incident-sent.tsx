/*
 * What the coach sees once an incident report is sent: the success tick (the only motion on a calm
 * screen), one sentence, the return-to-play start when there is one, and "Open the report". The
 * guardian is told by the server (a push that names no child and carries no detail); this screen
 * never promises more than that.
 */
import type { IncidentView } from "@academorix/api";
import { router } from "expo-router";
import { Button } from "heroui-native";
import { ScrollView, Text, View } from "react-native";

import { RtpProgress } from "@/src/components/safety/rtp-progress";
import { SuccessTick } from "@/src/components/ui/success-tick";
import { Title } from "@/src/components/ui/typography";
import { useI18n } from "@/src/components/i18n/i18n";
import { verticalScrollProps } from "@/src/functions/scroll.function";

export function IncidentSent({ incident: i }: { incident: IncidentView }) {
  const { t } = useI18n();
  return (
    <ScrollView
      {...verticalScrollProps()}
      testID="incidentReport.sent"
      contentContainerClassName="gap-5 px-5 pb-10 pt-10"
    >
      <View accessible accessibilityRole="alert" className="items-center gap-3">
        <SuccessTick size={72} label={t("mobile.safety.report.sentTitle")} />
        <Title className="text-center">{t("mobile.safety.report.sentTitle")}</Title>
        <Text className="text-center font-body text-sm text-muted">
          {t("mobile.safety.report.sentBody", { name: i.athleteName })}
        </Text>
      </View>
      {i.rtp ? (
        <View className="gap-2">
          <Text className="font-body-semibold text-base text-foreground">
            {t("mobile.safety.report.rtpStarted")}
          </Text>
          <RtpProgress rtp={i.rtp} />
        </View>
      ) : null}
      <Button
        testID="incidentReport.open"
        size="lg"
        accessibilityLabel={t("mobile.safety.report.open")}
        onPress={() => {
          router.back();
          router.push({ pathname: "/safety/incident/[id]", params: { id: i.id } });
        }}
      >
        <Button.Label className="font-body-semibold">{t("mobile.safety.report.open")}</Button.Label>
      </Button>
      <Button
        testID="incidentReport.done"
        variant="secondary"
        accessibilityLabel={t("mobile.safety.done")}
        onPress={() => router.back()}
      >
        <Button.Label className="font-body-semibold">{t("mobile.safety.done")}</Button.Label>
      </Button>
    </ScrollView>
  );
}
