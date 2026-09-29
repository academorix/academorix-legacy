import { router } from "expo-router";
import { CalendarPlus, ChevronRight } from "lucide-react-native";
import { PressableFeedback } from "heroui-native";
import { Text, View } from "react-native";

import { Icon } from "@/components/ui/icon";

/** Entry point to the ICS subscription sheet, shown on every schedule. */
export function SubscribeRow() {
  return (
    <PressableFeedback
      accessibilityRole="button"
      accessibilityLabel="Subscribe to calendar"
      accessibilityHint="Adds your sessions to Google, Apple or Outlook calendar"
      onPress={() => router.push("/calendar-subscribe")}
      className="flex-row items-center gap-3 rounded-md border border-border bg-surface px-3 py-2.5"
    >
      <Icon as={CalendarPlus} size={18} color="muted" />
      <View className="flex-1">
        <Text className="font-body-semibold text-sm text-foreground">Subscribe to calendar</Text>
        <Text className="font-body text-xs text-muted">
          Sessions show up in your phone's calendar and stay up to date
        </Text>
      </View>
      <Icon as={ChevronRight} mirror size={16} color="muted" />
    </PressableFeedback>
  );
}
