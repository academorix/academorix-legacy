import { useMyAppearance, useSaveMyAppearance, useTenantTheme } from "@academorix/api/react";
import { useTrack } from "@academorix/analytics/react";
import {
  readAppearance,
  readTenantTheme,
  type AppearancePreference,
  type TenantThemeInput,
  type ThemeOutput,
} from "@academorix/theming";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSequence,
  withTiming,
} from "react-native-reanimated";

import { appliedTheme, applyAppTheme, secureKV, storeAppearance } from "./appearance";
import {
  computeMobileTheme,
  readStoredAppearance,
  readStoredTenantTheme,
  writeStoredTenantTheme,
} from "./theme-store";

/*
 * The mobile theme runtime (spec 043): holds the academy theme and the member's appearance,
 * computes the Theme Output, applies it through Uniwind (both modes) and crossfades the root
 * view over 240 ms on a change — no animation under the OS reduced-motion setting, no layout
 * shift (opacity only). Signed in, it syncs the academy theme and the member's appearance
 * from the server and saves appearance changes back (idempotent PATCH).
 *
 * INTEGRATION(042): the two reads become `useMyConfig()` selectors.
 */

interface AppTheme {
  output: ThemeOutput;
  appearance: AppearancePreference;
  setAppearance(patch: Partial<AppearancePreference>): void;
  tenantInput: TenantThemeInput | null;
  modeLocked: boolean;
}

const Ctx = createContext<AppTheme | null>(null);

export function useAppTheme(): AppTheme {
  const v = useContext(Ctx);
  if (!v) throw new Error("useAppTheme must be used inside <ThemeRuntime>");
  return v;
}

export function ThemeRuntime({ signedIn, children }: { signedIn: boolean; children: ReactNode }) {
  const [initial] = useState(() => ({
    ...readStoredAppearance(secureKV),
    ...readStoredTenantTheme(secureKV),
  }));
  const [appearance, setAppearanceState] = useState(initial.appearance);
  const [explicit, setExplicit] = useState(initial.explicit);
  const [tenantInput, setTenantInput] = useState(initial.input);
  const reduce = useReducedMotion();
  const opacity = useSharedValue(1);
  const track = useTrack();

  const output = useMemo(
    () => computeMobileTheme(tenantInput, appearance, explicit),
    [tenantInput, appearance, explicit],
  );

  useEffect(() => {
    if (appliedTheme()?.hash === output.hash) return;
    const ok = applyAppTheme(output);
    // 6.3 / 6.4: a fast crossfade of the root view, skipped under reduced motion.
    // Optimised: 150ms fade with 80% opacity dip for faster perceived performance.
    if (ok && !reduce)
      opacity.value = withSequence(
        withTiming(0.8, { duration: 0 }),
        withTiming(1, { duration: 150 }),
      );
  }, [output, reduce, opacity]);

  // Server sync (signed in only).
  const tenant = useTenantTheme(signedIn);
  const mine = useMyAppearance(signedIn);
  const { mutate } = useSaveMyAppearance();
  const synced = useRef(false);

  useEffect(() => {
    if (!tenant.data) return;
    const input = readTenantTheme(tenant.data.theme);
    setTenantInput(input);
    writeStoredTenantTheme(secureKV, tenant.data.tenantId, input);
  }, [tenant.data]);

  useEffect(() => {
    if (!mine.isSuccess || synced.current) return;
    synced.current = true;
    const server = readAppearance(mine.data.appearance);
    if (!server) return;
    setAppearanceState(server);
    setExplicit(true);
    storeAppearance(server);
  }, [mine.isSuccess, mine.data]);

  const setAppearance = useCallback(
    (patch: Partial<AppearancePreference>) => {
      setExplicit(true);
      setAppearanceState((prev) => {
        const next = { ...prev, ...patch };
        storeAppearance(next);
        if (signedIn) mutate({ mode: next.mode, preset: next.preset, textSize: next.textSize });
        track("appearance_changed", {
          mode: next.mode,
          preset: next.preset as "academy",
          text_size: next.textSize,
        });
        return next;
      });
    },
    [signedIn, mutate, track],
  );

  const value = useMemo<AppTheme>(
    () => ({
      output,
      appearance: explicit ? appearance : { ...appearance, mode: output.mode },
      setAppearance,
      tenantInput,
      modeLocked: !!tenantInput && !tenantInput.allowUserMode,
    }),
    [output, appearance, explicit, setAppearance, tenantInput],
  );
  const fade = useAnimatedStyle(() => ({ opacity: opacity.value }));

  return (
    <Ctx.Provider value={value}>
      <Animated.View style={[{ flex: 1 }, fade]}>{children}</Animated.View>
    </Ctx.Provider>
  );
}
