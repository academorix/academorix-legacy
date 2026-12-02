/*
 * What the signer sees right after signing: the success tick (the one piece of motion on a calm
 * screen), a sentence and "Done". The signed copy itself is on the form's page afterwards.
 */
import { router } from "expo-router";
import { Button } from "heroui-native";
import { ScrollView, Text, View } from "react-native";

import { SuccessTick } from "@/src/components/ui/success-tick";
import { Title } from "@/src/components/ui/typography";
import { useI18n } from "@/src/components/i18n/i18n";
import { verticalScrollProps } from "@/src/functions/scroll.function";

export function DocumentSigned({ title, athlete }: { title: string; athlete: string }) {
  const { t } = useI18n();
  return (
    <ScrollView
      {...verticalScrollProps()}
      testID="documentSign.signed"
      contentContainerClassName="gap-5 px-5 pb-10 pt-10"
    >
      <View accessible accessibilityRole="alert" className="items-center gap-3">
        <SuccessTick size={72} label={t("mobile.documents.signForm.signed")} />
        <Title className="text-center">{t("mobile.documents.signForm.signed")}</Title>
        <Text className="text-center font-body text-sm text-muted">
          {t("mobile.documents.signForm.signedDesc", { title, athlete })}
        </Text>
      </View>
      <Button
        testID="documentSign.done"
        size="lg"
        accessibilityLabel={t("mobile.safety.common.done")}
        onPress={() => router.back()}
      >
        <Button.Label className="font-body-semibold">{t("mobile.safety.common.done")}</Button.Label>
      </Button>
    </ScrollView>
  );
}
