/*
 * The scope sheet's options (mobile revamp B6, board `MobileArrivalSwitch` frame 7): which of your
 * teams, branches or levels the app shows. The options and the level words come from the session
 * (`useActiveScope`, the tenant's own renames), never from a word written here. Grouped by level,
 * the current one marked with a pill and a check (never colour alone). The behaviour is the tenancy
 * package's `ScopeList`: picking sets the active scope and calls `onPicked`.
 */
import { useActiveScope } from "@academorix/tenancy";
import { Text, View } from "react-native";

import { Pill } from "@/components/ui/pill";
import { PressableScale } from "@/components/ui/press";
import { Rise } from "@/components/ui/rise";
import { Eyebrow } from "@/components/ui/typography";
import { useI18n } from "@/lib/i18n";

export function ScopePicker({ onPicked }: { onPicked?: (id: string | null) => void }) {
  const { t } = useI18n();
  const { options, scope, setScope } = useActiveScope();
  const currentId = scope?.id ?? null;
  const groups: { title: string | null; items: (typeof options)[number][] }[] = [];
  for (const o of options) {
    const g = groups.at(-1);
    if (g && g.title === o.levelLabel) g.items.push(o);
    else groups.push({ title: o.levelLabel, items: [o] });
  }
  return (
    <View className="gap-5">
      {groups.map((g, i) => (
        <Rise key={`${g.title ?? "all"}-${i}`} index={i + 1} className="gap-2">
          {g.title ? <Eyebrow className="px-1">{g.title}</Eyebrow> : null}
          <View className="overflow-hidden rounded-xl border border-border bg-surface">
            {g.items.map((o, j) => {
              const selected = o.id === currentId;
              return (
                <PressableScale
                  key={o.id ?? "all"}
                  testID={`scopeList.${o.id ?? "all"}`}
                  accessibilityRole="button"
                  accessibilityLabel={`${o.label}${o.context ? `, ${o.context}` : ""}${
                    selected ? `, ${t("mobile.switch.scope.selected")}` : ""
                  }`}
                  accessibilityState={{ selected }}
                  className={`min-h-14 flex-row items-center gap-3 px-4 py-2 ${
                    j > 0 ? "border-t border-separator" : ""
                  }`}
                  onPress={() => {
                    setScope(o.id);
                    onPicked?.(o.id);
                  }}
                >
                  <View className="min-w-0 flex-1">
                    <Text
                      numberOfLines={1}
                      maxFontSizeMultiplier={1.4}
                      className="font-body-semibold text-base text-foreground"
                    >
                      {o.label}
                    </Text>
                    {o.context ? (
                      <Text
                        numberOfLines={1}
                        maxFontSizeMultiplier={1.4}
                        className="font-body text-sm text-muted"
                      >
                        {o.context}
                      </Text>
                    ) : null}
                  </View>
                  {selected ? (
                    <Pill label={t("mobile.switch.scope.showing")} tone="success" />
                  ) : null}
                </PressableScale>
              );
            })}
          </View>
        </Rise>
      ))}
    </View>
  );
}
