import { MODULE_FLAGS, isModuleKey } from "@academorix/api";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Button } from "heroui-native";
import { Text, View } from "react-native";

import { useT } from "@/lib/i18n";

/**
 * The one "Coming soon" screen. A route whose module is off in this environment (module
 * flags, `@academorix/api` MODULE_FLAGS) lands here — never on a screen with demo data.
 */
export default function ComingSoon() {
  const t = useT();
  const router = useRouter();
  const { module } = useLocalSearchParams<{ module?: string }>();
  const name =
    module && isModuleKey(module)
      ? t.dynamic(`setting.modules.${module}`, MODULE_FLAGS[module].label)
      : t("common.comingSoon");
  return (
    <View
      testID="comingSoon.root"
      className="flex-1 items-center justify-center gap-3 bg-background px-8"
    >
      <Text
        testID={module && isModuleKey(module) ? `comingSoon.module.${module}` : undefined}
        className="text-center text-2xl font-bold text-foreground"
      >
        {name}
      </Text>
      <Text className="text-center text-base text-muted">{t("common.comingSoon")}</Text>
      <Text className="text-center text-sm text-muted">
        {t("mobile.comingSoon.body", { name })}
      </Text>
      <Button
        variant="secondary"
        onPress={() => (router.canGoBack() ? router.back() : router.replace("/"))}
      >
        <Button.Label>{t("mobile.comingSoon.back")}</Button.Label>
      </Button>
    </View>
  );
}
