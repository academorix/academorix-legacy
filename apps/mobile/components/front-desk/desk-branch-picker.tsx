import { isApiError } from "@academorix/api";
import type { useDeskBranch } from "@academorix/api/react";
import { useScopeLabel } from "@academorix/tenancy";
import { PressableFeedback } from "heroui-native";
import { Check } from "lucide-react-native";
import { Text, View } from "react-native";

import { Icon } from "@/components/ui/icon";
import { Eyebrow } from "@/components/ui/typography";
import * as Haptics from "@/lib/haptics";
import { useI18n } from "@/lib/i18n";
import { useToast } from "@/lib/toast";

/**
 * The desk's branch (`frontDesk.defaultBranch`, spec 057 V.28): one chip per branch the member
 * is granted, the saved one preselected. A pick is saved for next time, on every device.
 * Renders nothing when there is one branch or none (nothing to choose, nothing filtered).
 * The selected chip carries a tick, so the choice is never colour alone.
 */
export function DeskBranchPicker({ desk }: { desk: ReturnType<typeof useDeskBranch> }) {
  const { t } = useI18n();
  const { toast } = useToast();
  const scopeLabel = useScopeLabel();
  if (!desk.branch) return null;
  const current = desk.branch.id;
  return (
    <View className="gap-2">
      <Eyebrow>{scopeLabel("branch")}</Eyebrow>
      <View accessibilityRole="radiogroup" className="flex-row flex-wrap gap-2">
        {desk.branches.map((b) => {
          const on = b.id === current;
          return (
            <PressableFeedback
              key={b.id}
              accessibilityRole="radio"
              accessibilityState={{ selected: on, checked: on, busy: on && desk.saving }}
              accessibilityLabel={t("mobile.frontDesk.branch.chipLabel", { name: b.name })}
              onPress={() => {
                if (on) return;
                void Haptics.selectionAsync();
                desk.choose(b.id, (e) =>
                  toast.show({
                    variant: "danger",
                    label: t("mobile.frontDesk.branch.saveFailed"),
                    description: isApiError(e) ? e.message : undefined,
                  }),
                );
              }}
              className={`min-h-11 flex-row items-center gap-1.5 rounded-md border px-3 py-2 ${on ? "border-accent bg-accent-soft" : "border-border bg-surface"}`}
            >
              {on ? <Icon as={Check} size={16} color="foreground" /> : null}
              <Text className="font-body-semibold text-sm text-foreground">{b.name}</Text>
            </PressableFeedback>
          );
        })}
      </View>
    </View>
  );
}
