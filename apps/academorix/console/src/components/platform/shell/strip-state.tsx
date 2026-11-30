import { useTenant } from "@academorix/tenancy";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { useLocation } from "react-router";

import { useSetup } from "@/components/dashboard/setup/use-setup";
import { BOOT_WAIT_MS } from "@/functions/boot/boot-wait.function";
import { useConsoleSession } from "@/components/console-session/console-session";

import { StripContext, type StripDecision } from "./strip-context";
import {
  nextStoredStrip,
  nextStripVisit,
  pickStrip,
  stripHolds,
  stripScope,
  stripWaiting,
  type StripVisit,
} from "./strip-model";
import { useStripReads } from "./strip-reads";
import { readStoredStrip, writeStoredStrip } from "./strip-store";

/*
 * The app strip's one decision per page visit (`strip-model.ts`; ui.md "The app strip: one slot,
 * most severe first"), with set-up mode beside it. Provided once around the console's shell.
 *
 * A repeat visit paints at once from the answer this device kept for the member and academy. Only
 * a boot with nothing kept (a member's first visit here, an academy never opened here) waits, at
 * most the boot wait: the loading screen (`hold`) covers the console meanwhile, so the frame's first
 * visible paint has its strip in place. The console stays mounted under it, so an academy switch
 * keeps its page while the next academy's strip is decided.
 */
export function StripProvider({ hold, children }: { hold: ReactNode; children: ReactNode }) {
  const { me } = useConsoleSession();
  const { tenant } = useTenant();
  const { pathname } = useLocation();
  const userId = me?.user.id ?? null;
  // The tenancy snapshot's academy: an academy switch replaces it before the reads are reset, so
  // the next academy's answers are never decided or kept under the last one.
  const tenantId = tenant?.id ?? me?.activeTenantId ?? null;
  const live = useSetup();
  const setup = useMemo(
    () => ({ settled: live.settled, active: live.active }),
    [live.settled, live.active],
  );
  const pick = pickStrip(useStripReads(setup));
  const stored = useMemo(() => readStoredStrip(userId, tenantId), [userId, tenantId]);

  const [closedBoot, setClosedBoot] = useState<number | null>(null);
  const [kept, setKept] = useState<StripVisit | null>(null);
  const visit = nextStripVisit(kept, {
    scope: stripScope(userId, tenantId),
    page: pathname,
    pick,
    setup,
    stored,
    closedBoot,
  });
  if (visit !== kept) setKept(visit);

  const boot = visit.boot;
  const waiting = stripWaiting(visit, closedBoot);
  useEffect(() => {
    if (!waiting) return;
    const id = window.setTimeout(() => setClosedBoot(boot), BOOT_WAIT_MS);
    return () => window.clearTimeout(id);
  }, [waiting, boot]);

  // The reads' latest answer is kept for the next visit (only when it changed).
  useEffect(() => {
    if (!userId || !tenantId) return;
    const prev = readStoredStrip(userId, tenantId);
    const answer = pick.variant
      ? { settled: pick.settled, kind: pick.kind, variant: pick.variant }
      : { settled: pick.settled, kind: pick.kind };
    const next = nextStoredStrip(prev, answer, setup);
    if (next && next !== prev) writeStoredStrip(userId, tenantId, next);
  }, [userId, tenantId, pick.settled, pick.kind, pick.variant, setup]);

  const close = useCallback(() => setClosedBoot(boot), [boot, setClosedBoot]);
  const kind = visit.strip.value;
  const variant = visit.variant.value ?? null;
  const setupMode = visit.setup.value ?? null;
  const value = useMemo<StripDecision>(
    () => ({ kind, variant, setup: setupMode, close }),
    [kind, variant, setupMode, close],
  );
  const holding = stripHolds(visit);
  return (
    <StripContext.Provider value={value}>
      <div className="contents" inert={holding}>
        {children}
      </div>
      {holding ? <div className="fixed inset-0 z-[100]">{hold}</div> : null}
    </StripContext.Provider>
  );
}
