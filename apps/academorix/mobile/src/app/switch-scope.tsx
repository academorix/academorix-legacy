import * as Haptics from "@/src/functions/haptics.function";
import { router } from "expo-router";
import { ScrollView, Text, View } from "react-native";

import { ScopePicker } from "@/src/components/settings/scope-picker";
import { Rise } from "@/src/components/ui/rise";
import { ToneGlow } from "@/src/components/ui/tone-glow";
import { Title } from "@/src/components/ui/typography";
import { useI18n } from "@/src/components/i18n/i18n";
import { verticalScrollProps } from "@/src/functions/scroll.function";

/** The scope sheet behind the header chip: which of your teams / branches to show. */
export default function SwitchScope() {
  const { t } = useI18n();
  return (
    <View className="flex-1 bg-background">
      <ToneGlow testID="switchScope.glow" height={220} />
      <ScrollView
        {...verticalScrollProps()}
        contentInsetAdjustmentBehavior="automatic"
        contentContainerClassName="gap-5 px-5 pb-10 pt-6"
        testID="switchScope.screen"
      >
        <Rise index={0} className="gap-2">
          <Title>{t("mobile.header.show")}</Title>
          <Text className="font-body text-sm text-muted">{t("mobile.switch.scope.body")}</Text>
        </Rise>
        <ScopePicker
          onPicked={() => {
            void Haptics.selectionAsync();
            if (router.canDismiss()) router.dismiss();
          }}
        />
      </ScrollView>
    </View>
  );
}
