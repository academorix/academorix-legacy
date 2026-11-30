import type { AcademorixMessageKey } from "@academorix/i18n/definitions";
import { Stack } from "expo-router";

import { useTabTitle } from "@/src/components/i18n/i18n";

import { useProfileToolbar } from "../header-toolbar/header-toolbar";
import { useTabHeaderOptions } from "../tab-stack/tab-stack";
import {
  hasProfileToolbar,
  screenOptions,
  type TabStackConfig,
} from "../tab-stack-model/tab-stack-model";

/** The hook a stack without a profile toolbar stands in with: nothing to draw. */
function useNoToolbar() {
  return null;
}

/**
 * The layout of a tab stack from data (rules: ./tab-stack-model.ts): the native stack with the
 * tab header options (useTabHeaderOptions), one `Stack.Screen` per row of `config.screens`, in
 * order. Use it as `export default makeTabStack({ screens: [...] })`. A layout with logic of its
 * own (form sheets, titles from other keys, custom headers) stays hand-written.
 */
export function makeTabStack(config: TabStackConfig<AcademorixMessageKey>) {
  // Fixed per layout, so the hook order never changes between renders.
  const useToolbar = hasProfileToolbar(config) ? useProfileToolbar : useNoToolbar;

  return function TabStackLayout() {
    const tabTitle = useTabTitle();
    const profileToolbar = useToolbar();
    return (
      <Stack screenOptions={useTabHeaderOptions()}>
        {config.screens.map((screen) =>
          screen.toolbar === "profile" ? (
            <Stack.Screen
              key={screen.name}
              name={screen.name}
              options={screenOptions(screen, tabTitle)}
            >
              {profileToolbar}
            </Stack.Screen>
          ) : (
            <Stack.Screen
              key={screen.name}
              name={screen.name}
              options={screenOptions(screen, tabTitle)}
            />
          ),
        )}
      </Stack>
    );
  };
}
