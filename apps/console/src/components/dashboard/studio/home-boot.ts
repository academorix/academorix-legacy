import { useEffect, useState } from "react";

import { useNow } from "@/lib/use-now";

import { TODAY_BOOT_WAIT_MS, useTodayBootSettled } from "../assistant/today-queue";
import { useSetup } from "../setup/use-setup";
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
 * side by side; the wait starts when the home opens.
 */

export interface HomeBootInput {
  /** False (the old shell, no role home) holds nothing and starts no Today read. */
  enabled: boolean;
  /** This home has the band (and so the Today card). */
  band: boolean;
  /** The set-up read: answered, and whether it says set-up mode. */
  setup: { settled: boolean; active: boolean };
}

export function useHomeBoot({ enabled, band, setup }: HomeBootInput): HomeBoot {
  const openedAt = useNow();
  const todaySettled = useTodayBootSettled(enabled && band, openedAt);
  const [waited, setWaited] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    const id = window.setTimeout(() => setWaited(true), TODAY_BOOT_WAIT_MS);
    return () => window.clearTimeout(id);
  }, [enabled]);
  const open = homeBootOpen({ enabled, setupSettled: setup.settled, todaySettled, waited });
  const [kept, setKept] = useState<HomeBoot>(() =>
    latchHomeBoot(HOME_BOOT_CLOSED, open, setup.active),
  );
  const next = latchHomeBoot(kept, open, setup.active);
  if (next !== kept) setKept(next);
  return next;
}

/** The boot of the role home of `kind`, with the set-up read behind it. */
export function useRoleHomeBoot(kind: HomeKind, enabled: boolean): HomeBoot {
  const setup = useSetup();
  return useHomeBoot({
    enabled,
    band: HOME_KIND_DEFS[kind].band,
    setup: { settled: setup.settled, active: setup.active },
  });
}
