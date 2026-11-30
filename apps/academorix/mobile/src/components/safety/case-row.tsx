/*
 * One help request in the list: its subject, the case number, category and date, and the status as
 * a pill with a word. A quiet pressable card (shared press feedback, no motion of its own).
 */
import type { CaseView } from "@academorix/api";
import { router } from "expo-router";
import { ChevronRight, MessageCircle } from "lucide-react-native";
import { Text, View } from "react-native";

import { CASE_STATUS } from "@/src/components/commerce/labels";
import { Icon } from "@/src/components/ui/icon";
import { Pill } from "@/src/components/ui/pill";
import { PressableScale } from "@/src/components/ui/press";
import { shortDate } from "@/src/functions/format.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { CASE_CATEGORY_KEY } from "@/src/functions/link-case-labels.function";

export function CaseRow({ item: c }: { item: CaseView }) {
  const { t } = useI18n();
  const st = CASE_STATUS[c.status];
  const status = t(st.labelKey);
  const detail = `${c.number} · ${t(CASE_CATEGORY_KEY[c.category])} · ${shortDate(c.openedAt)}`;
  return (
    <PressableScale
      testID={`cases.item.${c.id}`}
      accessibilityRole="button"
      accessibilityLabel={`${c.subject}, ${c.number}, ${status}`}
      onPress={() => router.push({ pathname: "/cases/[id]", params: { id: c.id } })}
      className="min-h-16 flex-row items-center gap-3 rounded-lg border border-border bg-surface px-4 py-3"
    >
      <View className="size-10 items-center justify-center rounded-lg bg-surface-secondary">
        <Icon as={MessageCircle} size={18} color="muted" />
      </View>
      <View className="min-w-0 flex-1 gap-1">
        <Text numberOfLines={2} className="font-body-semibold text-base text-foreground">
          {c.subject}
        </Text>
        <Text numberOfLines={2} className="font-body text-xs text-muted">
          {detail}
        </Text>
        <View className="flex-row">
          <Pill label={status} tone={st.tone} rowHeight />
        </View>
      </View>
      <Icon as={ChevronRight} mirror size={16} color="muted" />
    </PressableScale>
  );
}
