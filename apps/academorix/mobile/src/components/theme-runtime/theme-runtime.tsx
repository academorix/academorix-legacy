import { useLoadedMemberConfig, useSaveMyAppearance } from "@academorix/api/react";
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
  useSharedValue,
  withSequence,
  withTiming,
} from "react-native-reanimated";
import { useReducedMotion } from "@/src/components/motion/motion";

import {
  appliedTheme,
  applyAppTheme,
  secureKV,
  storeAppearance,
} from "../../functions/appearance.function";
import {
  computeMobileTheme,
  readStoredAppearance,
  readStoredTenantTheme,
  writeStoredTenantTheme,
} from "../../functions/theme-store.function";

/*
 * The mobile theme runtime (spec 043): holds the academy theme and the member's appearance,
 * computes the Theme Output, applies it through Uniwind (both modes) and crossfades the root
 * view over 240 ms on a change — no animation under the OS reduced-motion setting, no layout
 * shift (opacity only). Signed in, it syncs the academy theme and the member's appearance
 * from the server and saves appearance changes back (idempotent PATCH).
 *
 * Both server inputs are read from the Member Config (`useLoadedMemberConfig`, spec 042).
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

  // Server sync (signed in only): both inputs arrive in the Member Config (spec 042).
  const member = useLoadedMemberConfig();
  const academy = signedIn && member?.academy?.status === "ok" ? member.academy : null;
  const { mutate, isPending } = useSaveMyAppearance();
  // The last server save applied (a cached payload, then the fresh one: only a newer one wins).
  const applied = useRef<string | null>(null);
  // While a local change is saving, a refetch can still carry the previous save: ignore it.
  // Declared before the appearance effect so it is current when that one runs.
  const saving = useRef(false);
  useEffect(() => {
    saving.current = isPending;
  }, [isPending]);

  // Signed out: the next member's saved appearance must not be compared with this one's.
  useEffect(() => {
    if (!signedIn) applied.current = null;
  }, [signedIn]);

  useEffect(() => {
    if (!academy) return;
    const input = readTenantTheme(academy.theme);
    // oxlint-disable-next-line react/set-state-in-effect -- the academy's theme arrives with the academy and is applied and stored for the next cold start
    setTenantInput(input);
    writeStoredTenantTheme(secureKV, academy.id, input);
  }, [academy]);

  const saved = signedIn ? (member?.appearance ?? null) : null;
  useEffect(() => {
    if (saving.current) return;
    if (!saved || (applied.current !== null && saved.updatedAt <= applied.current)) return;
    applied.current = saved.updatedAt;
    const server = readAppearance(saved);
    if (!server) return;
    // oxlint-disable-next-line react/set-state-in-effect -- the member's saved appearance arrives from the server and is applied once per newer version
    setAppearanceState(server);
    setExplicit(true);
    storeAppearance(server);
  }, [saved]);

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
