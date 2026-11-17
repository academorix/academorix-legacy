import { isApiError } from "@academorix/api";
import type { useDeskBranch } from "@academorix/api/react";
import { useScopeLabel } from "@academorix/tenancy";
import { View } from "react-native";

import { ChoiceChip } from "@/components/ui/choice-chip";
import * as Haptics from "@/lib/haptics";
import { Eyebrow } from "@/components/ui/typography";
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
            <ChoiceChip
              key={b.id}
              testID={`desk.branch.${b.id}`}
              role="radio"
              size="touch"
              shape="soft"
              label={b.name}
              accessibilityLabel={t("mobile.frontDesk.branch.chipLabel", { name: b.name })}
              selected={on}
              busy={on && desk.saving}
              onPress={() => {
                if (on) return;
                desk.choose(b.id, (e) => {
                  void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
                  toast.show({
                    variant: "danger",
                    label: t("mobile.frontDesk.branch.saveFailed"),
                    description: isApiError(e) ? e.message : undefined,
                  });
                });
              }}
            />
          );
        })}
      </View>
    </View>
  );
}
