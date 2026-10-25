import { useEffect, useRef, type ReactNode } from "react";
import { Keyboard, ScrollView, useWindowDimensions, View } from "react-native";

import { SafeAreaView } from "@/components/ui/styled";
import { AUTH_FORM_MAX_WIDTH, authLayoutFor } from "@/lib/layout";
import { verticalScrollProps } from "@/lib/scroll";

import { BrandPanel } from "./brand-panel";

/*
 * The app's Auth Frame (spec 044, Requirement 2) — every full-screen auth step (sign-in, the
 * two-step code) renders inside it. Keyed on the window WIDTH, never the device type:
 *
 *   < 768 pt   one column — the phone layout, the form capped at 460 pt so a large phone in
 *              landscape doesn't stretch it;
 *   ≥ 768 pt   the console's two panes: the form column on the reading-start side, centred both
 *              ways at ≤ 460 pt, and the Brand Panel (the carousel) as an inset, rounded stage.
 *
 * Arabic needs no special case: the row follows the layout direction, so the form sits on the
 * right and the panel on the left (2.5). An iPad in Slide Over or a narrow Split View is
 * < 768 pt and gets the one-column frame; rotation and resizes re-render through
 * `useWindowDimensions`.
 */
export function AuthFrame({
  held = false,
  gap = "gap-8",
  children,
}: {
  /** The person is working in the form: the panel holds its rotation. */
  held?: boolean;
  /** Vertical rhythm between the form column's children. */
  gap?: "gap-6" | "gap-8";
  children: ReactNode;
}) {
  const layout = useAuthLayout();
  const scroll = useRef<ScrollView>(null);

  // MOB-003: the form ends in its primary button; when the keyboard opens, bring it into view.
  useEffect(() => {
    const sub = Keyboard.addListener("keyboardDidShow", () =>
      scroll.current?.scrollToEnd({ animated: true }),
    );
    return () => sub.remove();
  }, []);

  const form = (
    <View className="flex-1">
      <ScrollView
        ref={scroll}
        {...verticalScrollProps()}
        // iOS pads the scroll area by the keyboard height (Android resizes the window itself).
        automaticallyAdjustKeyboardInsets
        contentContainerClassName={
          layout.split ? "grow justify-center px-10 py-12" : "px-5 pb-12 pt-4"
        }
        keyboardShouldPersistTaps="handled"
      >
        <View
          className={gap}
          style={{ width: "100%", maxWidth: AUTH_FORM_MAX_WIDTH, alignSelf: "center" }}
        >
          {children}
        </View>
      </ScrollView>
    </View>
  );

  if (!layout.split) return <SafeAreaView className="flex-1 bg-background">{form}</SafeAreaView>;

  return (
    <SafeAreaView className="flex-1 flex-row bg-background">
      <View style={{ flex: layout.formFlex }}>{form}</View>
      <View className="py-3 pe-3" style={{ flex: layout.panelFlex }}>
        <BrandPanel held={held} />
      </View>
    </SafeAreaView>
  );
}

/** The Auth Frame's layout at the current window width (re-renders on rotation / resize). */
export function useAuthLayout() {
  const { width } = useWindowDimensions();
  return authLayoutFor(width);
}
