import { MODULE_FLAGS, isModuleKey } from "@academorix/api";
import { useLocalSearchParams, useRouter } from "expo-router";

import { MessageScreen } from "@/src/components/ui/message-screen";
import { useT } from "@/src/components/i18n/i18n";

/**
 * The one "Coming soon" screen. A route whose module is off in this environment (module
 * flags, `@academorix/api` MODULE_FLAGS) lands here — never on a screen with demo data. A full-page
 * state, so it carries the brand illustration: `onboarding` (a stopwatch about to start).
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
    <MessageScreen
      shell="plain"
      rootTestID="comingSoon.root"
      testID={module && isModuleKey(module) ? `comingSoon.module.${module}` : "comingSoon.message"}
      illustration="onboarding"
      title={name}
      description={t("mobile.comingSoon.body", { name })}
      action={{
        label: t("mobile.comingSoon.back"),
        onPress: () => (router.canGoBack() ? router.back() : router.replace("/")),
      }}
    />
  );
}
