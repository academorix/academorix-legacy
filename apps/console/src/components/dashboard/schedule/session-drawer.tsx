import type { BoardSession, ScheduleBoard } from "@academorix/api";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useEffect, useState } from "react";

import { useT } from "@/lib/i18n";

import { useMediaQuery } from "../crud/use-media-query";
import { OverlaySheet } from "../drawer";
import { SessionPanel } from "./session-panel";

/*
 * The session drawer on the Schedule canvas. ≥ 900px it docks on the end side as a
 * floating panel (same 8px inset + radius as the drawer system) WITHOUT a backdrop, so
 * the grid stays visible and interactive — click another session and the drawer swaps.
 * Below 900px it is the drawer system's bottom sheet.
 */
export function SessionDrawer({
  board,
  session,
  onClose,
  onCancel,
}: {
  board: ScheduleBoard;
  session: BoardSession | undefined;
  onClose: () => void;
  onCancel: (s: BoardSession) => void;
}) {
  const t = useT();
  const wide = useMediaQuery("(min-width: 900px)");
  const reduce = useReducedMotion();
  // Keep the last session so the sheet's exit animation still has content.
  const [lastSession, setLastSession] = useState(session);
  if (session && session !== lastSession) setLastSession(session);
  const shown = session ?? lastSession;

  useEffect(() => {
    if (!wide || !session) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [wide, session, onClose]);

  if (!wide)
    return (
      <OverlaySheet
        ariaLabel={
          shown
            ? t("console.ops.schedule.sessionOf", { team: shown.teamName })
            : t("console.ops.schedule.session")
        }
        isOpen={Boolean(session)}
        size="sm"
        onOpenChange={(open) => (open ? undefined : onClose())}
      >
        <div className="min-h-0 flex-1 overflow-y-auto p-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
          {shown ? (
            <SessionPanel
              board={board}
              session={shown}
              onCancel={() => onCancel(shown)}
              onClose={onClose}
            />
          ) : null}
        </div>
      </OverlaySheet>
    );

  return (
    <AnimatePresence initial={false}>
      {session ? (
        <motion.aside
          key="session-drawer"
          animate={{ opacity: 1, x: 0 }}
          aria-label={t("console.ops.schedule.sessionDetails")}
          className="m-2 ms-0 w-[360px] max-w-[40%] shrink-0 overflow-y-auto rounded-surface shadow-overlay"
          data-slot="session-drawer"
          exit={{ opacity: 0, x: reduce ? 0 : 24 }}
          initial={{ opacity: 0, x: reduce ? 0 : 24 }}
          transition={{ duration: reduce ? 0 : 0.22, ease: [0.32, 0.72, 0, 1] }}
        >
          <SessionPanel
            board={board}
            session={session}
            onCancel={() => onCancel(session)}
            onClose={onClose}
          />
        </motion.aside>
      ) : null}
    </AnimatePresence>
  );
}
