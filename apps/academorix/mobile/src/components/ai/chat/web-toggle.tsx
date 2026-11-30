import { Button } from "heroui-native";
import { Check, Globe } from "lucide-react-native";
import { Text } from "react-native";

import { Icon } from "@/src/components/ui/icon";
import * as Haptics from "@/src/functions/haptics.function";
import { useI18n } from "@/src/components/i18n/i18n";

/*
 * "Search the web" above the assistant sheet's composer (cbc6fc6270:docs/plans/ai-assistant-phases-2026-11-11.md
 * item 11; apps/academorix/docs/src/internal/standards/ui.md "Assistant answers"). Shown only while the server says
 * `features.webSearch`; the server decides again on every question. While on, the next question
 * goes alone to the web search (nothing from the screen or the chat, nothing saved). On / off is
 * the button's selected state, a tick instead of the globe, and the variant — never colour alone.
 */
export function WebToggle({
  selected,
  isDisabled,
  onChange,
}: {
  selected: boolean;
  isDisabled?: boolean;
  onChange: (on: boolean) => void;
}) {
  const { t } = useI18n();
  return (
    <Button
      size="sm"
      variant={selected ? "secondary" : "ghost"}
      isDisabled={isDisabled}
      accessibilityRole="switch"
      accessibilityLabel={t("mobile.ai.web.toggleA11y")}
      accessibilityState={{ checked: selected, disabled: !!isDisabled }}
      className="min-h-11 self-start"
      onPress={() => {
        void Haptics.selectionAsync();
        onChange(!selected);
      }}
    >
      <Icon as={selected ? Check : Globe} size={16} color={selected ? "foreground" : "muted"} />
      <Text className="font-body-medium text-sm text-foreground">{t("mobile.ai.web.toggle")}</Text>
    </Button>
  );
}
