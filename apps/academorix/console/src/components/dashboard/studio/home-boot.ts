import { useEffect, useState } from "react";

import { useNow } from "@/hooks/use-now";

import { TODAY_BOOT_WAIT_MS, useTodayBootSettled } from "../assistant/today-queue";
import { useSetupVisit } from "../setup/setup-visit";
import {
  HOME_BOOT_CLOSED,
  HOME_KIND_DEFS,
  homeBootOpen,
  latchHomeBoot,
  type HomeBoot,
  type HomeKind,
} from "./role-home-model";

/*
 * The role home's boot (role-home-model "the boot"): one wait of at most `TODAY_BOOT_WAIT_MS`
 * for the reads that decide the shape of the home's top section, so the set-up card, the page
 * header, the greeting band and the Today card paint in their final shape. The reads run at once,
 * side by side; the wait starts when the home opens. Set-up mode is the console's decision for
 * this page visit (`setup-visit.tsx`), the same one the set-up strip shows, taken at once on a
 * repeat visit from the answer kept on this device.
 */

export interface HomeBootInput {
  /** False (the old shell, no role home) holds nothing and starts no Today read. */
  enabled: boolean;
  /** This home has the band (and so the Today card). */
  band: boolean;
  /** The set-up decision: taken, and whether it says set-up mode. */
  setup: { settled: boolean; active: boolean };
  /** Called when the wait runs out (ends the set-up visit's wait in the same render). */
  onWaited?: () => void;
}

/** The boot, and whether its wait ran out (first-run cards wait no longer than that). */
export interface HomeBootState {
  boot: HomeBoot;
  waited: boolean;
}

export function useHomeBootState({ enabled, band, setup, onWaited }: HomeBootInput): HomeBootState {
  const openedAt = useNow();
  const todaySettled = useTodayBootSettled(enabled && band, openedAt);
  const [waited, setWaited] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    const id = window.setTimeout(() => {
      setWaited(true);
      onWaited?.();
    }, TODAY_BOOT_WAIT_MS);
    return () => window.clearTimeout(id);
    // `onWaited` is stable for a page visit (the set-up visit's `close`), so the wait starts once.
  }, [enabled, onWaited]);
  const open = homeBootOpen({ enabled, setupSettled: setup.settled, todaySettled, waited });
  const [kept, setKept] = useState<HomeBoot>(() =>
    latchHomeBoot(HOME_BOOT_CLOSED, open, setup.active),
  );
  const next = latchHomeBoot(kept, open, setup.active);
  if (next !== kept) setKept(next);
  return { boot: next, waited: enabled && waited };
}

export function useHomeBoot(input: HomeBootInput): HomeBoot {
  return useHomeBootState(input).boot;
}

/**
 * The boot of the role home of `kind`, with the page visit's set-up decision behind it. A repeat
 * visit has that decision at once (the answer kept on this device), so the header does not wait.
 * If the read corrects a kept answer inside the boot wait (rare), the home follows it, so the
 * set-up card and the set-up strip always agree.
 */
export function useRoleHomeBoot(kind: HomeKind, enabled: boolean): HomeBootState {
  const setup = useSetupVisit();
  const state = useHomeBootState({
    enabled,
    band: HOME_KIND_DEFS[kind].band,
    setup: { settled: setup.decided !== null, active: setup.decided === true },
    onWaited: setup.close,
  });
  const active =
    state.boot.header && setup.decided !== null ? setup.decided : state.boot.setupActive;
  return active === state.boot.setupActive
    ? state
    : { ...state, boot: { ...state.boot, setupActive: active } };
}
