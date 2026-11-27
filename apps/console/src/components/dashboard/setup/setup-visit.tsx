import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { useLocation } from "react-router";

import { BOOT_WAIT_MS } from "@/lib/boot-wait";
import { useConsoleSession } from "@/lib/console-session";

import { nextSetupVisit, setupVisitKey, type SetupVisit } from "./setup-visit-model";
import { useSetup } from "./use-setup";

/*
 * The console's one set-up mode decision per page visit (`setup-visit-model.ts`), shared by the
 * set-up strip (shell) and the role home (its boot, the set-up card, the band). Provided once
 * around the console's shell; until the first visit is decided the provider shows `hold` (the
 * console's loading screen), so the strip is in place from the shell's first paint.
 */

export interface SetupVisitValue {
  /** Set-up mode on this page visit; null while it is being decided (at most the boot wait). */
  decided: boolean | null;
  /** Ends this visit's wait now (the role home's own boot wait ran out first): undecided means not in set-up mode. */
  close(): void;
}

const SetupVisitContext = createContext<SetupVisitValue | null>(null);

export function SetupVisitProvider({ hold, children }: { hold: ReactNode; children: ReactNode }) {
  const { status } = useConsoleSession();
  const visit = useSetupVisitState(status === "ready");
  // Children are props: a readiness refetch re-renders this provider, never the shell under it.
  return visit.booted ? (
    <SetupVisitContext.Provider value={visit.value}>{children}</SetupVisitContext.Provider>
  ) : (
    hold
  );
}

function useSetupVisitState(ready: boolean): { booted: boolean; value: SetupVisitValue } {
  const { pathname } = useLocation();
  const { me } = useConsoleSession();
  const setup = useSetup();
  const [waitedFor, setWaitedFor] = useState<number | null>(null);
  const [kept, setKept] = useState<SetupVisit | null>(null);
  const next = nextSetupVisit(kept, {
    visit: setupVisitKey(me?.activeTenantId ?? null, pathname),
    // Before the session is ready the read is not even made: nothing is known yet.
    settled: ready && setup.settled,
    active: setup.active,
    waitedFor,
  });
  if (next !== kept) setKept(next);
  const n = next.n;
  const open = ready && next.decided === null;
  useEffect(() => {
    if (!open) return;
    const id = window.setTimeout(() => setWaitedFor(n), BOOT_WAIT_MS);
    return () => window.clearTimeout(id);
  }, [open, n]);
  const close = useCallback(() => setWaitedFor(n), [n]);
  const value = useMemo<SetupVisitValue>(
    () => ({ decided: next.decided, close }),
    [next.decided, close],
  );
  return { booted: next.booted, value };
}

/**
 * This page visit's set-up mode decision. Outside the provider (a test, a page shown on its own)
 * it follows the read: undecided until it answers.
 */
export function useSetupVisit(): SetupVisitValue {
  const shared = useContext(SetupVisitContext);
  const setup = useSetup();
  const own = setup.settled ? setup.active : null;
  return shared ?? { decided: own, close: noop };
}

const noop = () => undefined;
