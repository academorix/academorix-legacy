import { Stack } from "expo-router";
import { useState, type ReactNode } from "react";
import { KeyboardAvoidingView, Platform, RefreshControl, ScrollView } from "react-native";

import { ToneGlow } from "@/src/components/ui/tone-glow";
import { verticalScrollProps } from "@/src/functions/scroll.function";

import { Screen } from "./screen";
import {
  formBody,
  formContentClass,
  formGlowProps,
  formHeaderTitle,
  formIsRefreshing,
  formKeyboardBehavior,
  formKeyboardOffset,
  formShellClass,
  type FormBody,
  type FormGlowInput,
} from "./form-screen-model";

export type FormScreenProps = {
  /** The form: the header block, the fields and any action that scrolls with them. */
  children?: ReactNode;
  /** An action area pinned under the scroll (a sheet's Save bar). Left out, actions stay in `children`. */
  footer?: ReactNode;
  /** A block pinned above the scroll (a sheet's own header). */
  header?: ReactNode;
  /**
   * The tone glow at the top of the body: `true` for its defaults, or `{ height, programme, testID }`.
   * It is drawn first inside the scroll, before `children`.
   */
  glow?: FormGlowInput;
  /** The native header title (a `Stack.Screen`). Left out, the header is the route's own. */
  headerTitle?: string;
  /**
   * Classes of the content container. A `scroll` body takes them whole (default
   * `gap-5 px-5 pb-10 pt-6`); a `screen` body appends them to `Screen`'s own.
   */
  contentClassName?: string;
  /** The iOS keyboard offset when a header sits above the form (0 on Android). Default: none. */
  keyboardOffset?: number;
  /** Maestro selector of the scrolling body (spec 050 `<screen>.root`). */
  testID?: string;
  /** Pull to refresh. */
  onRefresh?: () => Promise<unknown>;
  /** Controls the spinner when the screen owns the refresh state; default follows the pull. */
  refreshing?: boolean;
  /** Paints `bg-background` on the frame (a screen whose parent has no ground of its own). */
  background?: boolean;
  /**
   * `scroll` (default) a plain vertical `ScrollView`; `screen` the kit `Screen` (large-title header
   * friendly, its own content classes).
   */
  body?: FormBody;
};

/**
 * The frame around a form: a keyboard-avoiding view (padding on iOS only) around a vertical scroll
 * that keeps taps while the keyboard is up, with an optional tone glow first, a pinned `header` and
 * `footer`, and a native header title. It renders the markup the form routes drew by hand and decides
 * markup only: the fields, validation, submit and when anything shows stay with the screen.
 * Persona-agnostic and free of data, so money, consent and special-category forms use it unchanged.
 */
export function FormScreen({
  children,
  footer,
  header,
  glow,
  headerTitle,
  contentClassName,
  keyboardOffset,
  testID,
  onRefresh,
  refreshing,
  background = false,
  body,
}: FormScreenProps) {
  const [pulling, setPulling] = useState(false);
  const kind = formBody(body);
  const heading = formHeaderTitle(headerTitle);
  const glowProps = formGlowProps(glow);
  const offset = formKeyboardOffset(Platform.OS, keyboardOffset);
  const content = formContentClass(kind, contentClassName);
  const tone = glowProps ? <ToneGlow {...glowProps} /> : null;

  const scroller =
    kind === "screen" ? (
      <Screen
        {...(testID !== undefined ? { testID } : {})}
        {...(onRefresh ? { onRefresh } : {})}
        {...(content ? { contentClassName: content } : {})}
        keyboardShouldPersistTaps="handled"
      >
        {tone}
        {children}
      </Screen>
    ) : (
      <ScrollView
        {...verticalScrollProps({ refreshable: !!onRefresh })}
        {...(testID !== undefined ? { testID } : {})}
        contentContainerClassName={content}
        keyboardShouldPersistTaps="handled"
        {...(onRefresh
          ? {
              refreshControl: (
                <RefreshControl
                  refreshing={formIsRefreshing(refreshing, pulling)}
                  onRefresh={() => {
                    setPulling(true);
                    void onRefresh().finally(() => setPulling(false));
                  }}
                />
              ),
            }
          : {})}
      >
        {tone}
        {children}
      </ScrollView>
    );

  const frame = (
    <KeyboardAvoidingView
      behavior={formKeyboardBehavior(Platform.OS)}
      {...(offset !== undefined ? { keyboardVerticalOffset: offset } : {})}
      className={formShellClass(background)}
    >
      {header}
      {scroller}
      {footer}
    </KeyboardAvoidingView>
  );

  if (!heading) return frame;
  return (
    <>
      <Stack.Screen options={{ title: heading }} />
      {frame}
    </>
  );
}
