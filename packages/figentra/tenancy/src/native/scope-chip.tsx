import { Pressable, Text } from "react-native";

import { useActiveScope } from "../core/context";

/*
 * The header's scope chip: shown only when the user holds grants on more than one scope
 * (a coach with two teams, a manager of two branches). Shows the active scope ("All teams" /
 * "U10 Boys"); the app opens its scope sheet (ScopeList) from `onPress`.
 */

export function ScopeChip({ onPress }: { onPress: () => void }) {
  const { multiScope, options, scope } = useActiveScope();
  if (!multiScope || options.length < 2) return null;
  const current = options.find((o) => o.id === (scope?.id ?? null)) ?? options[0]!;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Showing ${current.label}`}
      accessibilityHint="Choose which of your scopes to show"
      hitSlop={8}
      className="flex-row items-center gap-1 self-start rounded-full border border-border bg-surface px-3 py-1.5 active:opacity-70"
      onPress={onPress}
    >
      <Text numberOfLines={1} className="max-w-48 font-body-semibold text-xs text-foreground">
        {current.label}
      </Text>
      <Text accessible={false} className="font-body-semibold text-xs text-muted">
        ▾
      </Text>
    </Pressable>
  );
}
