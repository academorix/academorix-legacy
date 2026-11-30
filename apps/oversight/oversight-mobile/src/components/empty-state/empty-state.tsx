import { Button, useThemeColor } from "heroui-native";
import type { LucideIcon } from "lucide-react-native";
import { Text, View } from "react-native";

/*
 * An empty or failed state: an icon, one sentence of what is here, one of what to do, and at most
 * one action (apps/academorix/docs/src/internal/standards/ui.md 6, "One sentence, then one action").
 */
export function EmptyState({
  icon: Icon,
  title,
  body,
  action,
}: {
  icon: LucideIcon;
  title: string;
  body?: string;
  action?: { label: string; onPress: () => void };
}) {
  const muted = useThemeColor("muted");
  return (
    <View className="flex-1 items-center justify-center gap-3 px-8 py-16">
      <View className="size-14 items-center justify-center rounded-full bg-surface-secondary">
        <Icon color={muted} size={26} />
      </View>
      <Text accessibilityRole="header" className="text-center font-heading text-lg text-foreground">
        {title}
      </Text>
      {body ? <Text className="text-center font-body text-sm text-muted">{body}</Text> : null}
      {action ? (
        <Button className="mt-2" size="md" variant="secondary" onPress={action.onPress}>
          <Button.Label>{action.label}</Button.Label>
        </Button>
      ) : null}
    </View>
  );
}
