import { Radio, RadioGroup } from "heroui-native";
import { Users } from "lucide-react-native";
import { Text, View } from "react-native";

import { Empty } from "@/src/components/ui/empty";
import { Icon } from "@/src/components/ui/icon";
import * as Haptics from "@/src/functions/haptics.function";
import { useI18n } from "@/src/components/i18n/i18n";

import { useAudienceInfo } from "./hooks";

/**
 * Where a post goes: only the scope paths the server says I may post to (`home.postPaths`). The
 * name and level word ("Team", "Branch") come from the academy's own scope tree.
 */
export function AudiencePicker({
  paths,
  value,
  onChange,
}: {
  paths: readonly string[];
  value: string | null;
  onChange: (path: string) => void;
}) {
  const { t } = useI18n();
  const info = useAudienceInfo();
  return (
    <View className="gap-2">
      <Text className="px-1 font-body-semibold text-sm text-muted">
        {t("mobile.community.compose.audience")}
      </Text>
      {paths.length === 0 ? (
        <Empty
          compact
          icon={Users}
          testID="community.audience.empty"
          title={t("mobile.community.state.noAudienceTitle")}
          description={t("mobile.community.state.noAudienceBody")}
        />
      ) : (
        <RadioGroup
          className="gap-0 overflow-hidden rounded-md border border-border bg-surface"
          value={value ?? undefined}
          onValueChange={(v) => {
            const next = paths.find((p) => p === v);
            if (next === undefined) return;
            void Haptics.selectionAsync();
            onChange(next);
          }}
        >
          {paths.map((p, i) => {
            const a = info(p);
            return (
              <RadioGroup.Item
                key={p}
                testID={`community.audience.${p}`}
                value={p}
                hitSlop={0}
                accessibilityLabel={a.level ? `${a.level}: ${a.name}` : a.name}
                className={`min-h-11 justify-start px-4 py-3 ${i ? "border-t border-border" : ""}`}
              >
                <Radio />
                <Icon as={Users} size={18} color="muted" />
                <View className="flex-1">
                  <Text className="font-body-semibold text-base text-foreground">{a.name}</Text>
                  {a.level ? <Text className="font-body text-xs text-muted">{a.level}</Text> : null}
                </View>
              </RadioGroup.Item>
            );
          })}
        </RadioGroup>
      )}
    </View>
  );
}
