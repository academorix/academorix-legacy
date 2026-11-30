import type { ReactNode } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  useWindowDimensions,
  View,
} from "react-native";

import { SafeAreaView } from "@/src/components/ui/styled";
import { ToneGlow } from "@/src/components/ui/tone-glow";
import { AUTH_FORM_MAX_WIDTH, authLayoutFor } from "@/src/functions/layout.function";
import { verticalScrollProps } from "@/src/functions/scroll.function";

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
  calm = false,
  children,
}: {
  /** The person is working in the form: the panel holds its rotation. */
  held?: boolean;
  /** Vertical rhythm between the form column's children. */
  gap?: "gap-6" | "gap-8";
  /**
   * A calm screen (suspended, a required security step): no tone pool and no rotating brand panel, one
   * quiet column at every width.
   */
  calm?: boolean;
  children: ReactNode;
}) {
  const layout = useAuthLayout();

  const form = (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      className="flex-1"
    >
      {/* The quiet accent pool behind the top of the form (no academy tone before sign-in). */}
      {calm ? null : <ToneGlow testID="auth.glow" height={layout.split ? 320 : 300} />}
      <ScrollView
        {...verticalScrollProps()}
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
    </KeyboardAvoidingView>
  );

  if (calm || !layout.split)
    return <SafeAreaView className="flex-1 bg-background">{form}</SafeAreaView>;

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
