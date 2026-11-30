/*
 * The pure rules of the tab-stack layouts (src/components/tab-stack-layout/tab-stack-layout.tsx), kept out of the
 * component so they are tested without rendering. No React, no native imports (types only).
 *
 * A tab stack is a list of screens, each one row of data: the route name, then either `home`
 * (the screen draws its own header, so the native bar is hidden) or a `title` key (the tab page
 * title, uppercase), plus any extra options, and `toolbar` for the profile toolbar in the header.
 */
import type { Stack } from "expo-router";
import type { ComponentProps } from "react";

type ScreenOptionsProp = NonNullable<ComponentProps<typeof Stack.Screen>["options"]>;
/** The options object (Stack.Screen also takes a function of the route; the tab stacks never do). */
type StackOptions = Exclude<ScreenOptionsProp, (...args: never[]) => unknown>;

/**
 * Home tabs draw their own header — the academy lockup (components/brand/academy-header) —
 * so the native bar is hidden rather than left as an empty large title.
 */
export const HOME_SCREEN_OPTIONS: StackOptions = { headerShown: false };

/** One screen of a tab stack. */
export type TabStackScreen<K extends string = string> = {
  /** The route name, as Expo Router knows it. */
  name: string;
  /** The title key; the screen title is `tabTitle(title)` (uppercase). Not set on a home screen. */
  title?: K;
  /** A home screen: the native header is hidden (HOME_SCREEN_OPTIONS). */
  home?: true;
  /** `profile`: the avatar and AI sparkle toolbar in this screen's header. */
  toolbar?: "profile";
  /**
   * Extra options on top of the title. A function when a value must be read at render time
   * (the header fonts follow the language), a plain object otherwise.
   */
  options?: StackOptions | (() => StackOptions);
};

/** What `makeTabStack` takes: the screens, in order. */
export type TabStackConfig<K extends string = string> = {
  screens: readonly TabStackScreen<K>[];
};

/** The options of one screen: the home rule, or the title (when set) then the extra options. */
export function screenOptions<K extends string>(
  screen: TabStackScreen<K>,
  tabTitle: (key: K) => string,
): StackOptions | undefined {
  if (screen.home) return HOME_SCREEN_OPTIONS;
  const extra = typeof screen.options === "function" ? screen.options() : screen.options;
  if (screen.title === undefined) return extra;
  return { title: tabTitle(screen.title), ...extra };
}

/** Whether any screen of the stack shows the profile toolbar. */
export function hasProfileToolbar<K extends string>(config: TabStackConfig<K>): boolean {
  return config.screens.some((screen) => screen.toolbar === "profile");
}
