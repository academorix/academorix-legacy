import { Pressable, Text, View } from "react-native";

import { useActiveScope } from "../core/context";
import { Check } from "./parts";

/** The scope sheet's options, grouped by level; picking one sets the active scope. */
export function ScopeList({ onPicked }: { onPicked?: (id: string | null) => void }) {
  const { options, scope, setScope } = useActiveScope();
  const currentId = scope?.id ?? null;
  const groups: { title: string | null; items: typeof options }[] = [];
  for (const o of options) {
    const g = groups.at(-1);
    if (g && g.title === o.levelLabel) (g.items as (typeof o)[]).push(o);
    else groups.push({ title: o.levelLabel, items: [o] });
  }
  return (
    <View className="gap-4">
      {groups.map((g, i) => (
        <View key={`${g.title ?? "all"}-${i}`} className="gap-2">
          {g.title ? (
            <Text
              accessibilityRole="header"
              className="font-body-semibold text-xs uppercase tracking-wider text-muted"
            >
              {g.title}
            </Text>
          ) : null}
          <View className="overflow-hidden rounded-md border border-border bg-surface">
            {g.items.map((o, j) => {
              const selected = o.id === currentId;
              return (
                <Pressable
                  key={o.id ?? "all"}
                  accessibilityRole="button"
                  accessibilityLabel={`${o.label}${o.context ? `, ${o.context}` : ""}${selected ? ", selected" : ""}`}
                  accessibilityState={{ selected }}
                  className={`flex-row items-center gap-3 px-4 py-3 active:opacity-70 ${j > 0 ? "border-t border-border" : ""}`}
                  onPress={() => {
                    setScope(o.id);
                    onPicked?.(o.id);
                  }}
                >
                  <View className="flex-1">
                    <Text
                      numberOfLines={1}
                      className="font-body-semibold text-base text-foreground"
                    >
                      {o.label}
                    </Text>
                    {o.context ? (
                      <Text numberOfLines={1} className="font-body text-sm text-muted">
                        {o.context}
                      </Text>
                    ) : null}
                  </View>
                  {selected ? <Check /> : null}
                </Pressable>
              );
            })}
          </View>
        </View>
      ))}
    </View>
  );
}
