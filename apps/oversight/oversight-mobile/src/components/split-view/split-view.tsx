import { useRouter, type Href } from "expo-router";
import { useCallback, useMemo, useState, type ReactNode } from "react";
import { useWindowDimensions, View } from "react-native";

import {
  hasTwoPanes,
  listPaneWidth,
  selectedInList,
  widthClassOf,
  type WidthClass,
} from "@/src/functions/layout.function";

/*
 * Tablet panes (OM-M4): a list and its record side by side from the medium width up; on a phone
 * the list alone, and a row pushes its record as a screen of its own. The width decides, never the
 * device (`src/functions/layout.function.ts`): an iPad in Slide Over gets the phone layout, a phone in landscape may
 * get two panes. The panes sit in a flex row, so in Arabic the list is on the right and the record
 * on its left without a line of code per direction.
 */

export function useWidthClass(): { width: number; widthClass: WidthClass; twoPanes: boolean } {
  const { width } = useWindowDimensions();
  const widthClass = widthClassOf(width);
  return { width, widthClass, twoPanes: hasTwoPanes(widthClass) };
}

/**
 * Which record a list shows, and what a press on a row does: on two panes it chooses the record
 * beside the list; on a phone it pushes the record's own screen (`href`).
 */
export function usePaneSelection(ids: readonly string[], href: (id: string) => Href) {
  const router = useRouter();
  const { widthClass, twoPanes } = useWidthClass();
  const [chosen, setChosen] = useState<string | null>(null);
  const selected = selectedInList(ids, chosen, widthClass);
  const open = useCallback(
    (id: string) => {
      if (twoPanes) setChosen(id);
      else router.push(href(id));
    },
    [twoPanes, router, href],
  );
  return useMemo(() => ({ selected, open, twoPanes }), [selected, open, twoPanes]);
}

export function SplitView({
  list,
  record,
  empty,
}: {
  list: ReactNode;
  /** The chosen record, or `null` while none is chosen. */
  record: ReactNode | null;
  /** What the record pane says while nothing is chosen. */
  empty: ReactNode;
}) {
  const { width, twoPanes } = useWidthClass();
  if (!twoPanes) return <View className="flex-1 bg-background">{list}</View>;
  return (
    <View className="flex-1 flex-row bg-background">
      <View className="border-e border-separator" style={{ width: listPaneWidth(width) }}>
        {list}
      </View>
      <View className="flex-1 bg-background">{record ?? empty}</View>
    </View>
  );
}
