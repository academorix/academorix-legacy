import { useDismissals } from "@academorix/api/react";
import { Button } from "@heroui/react";
import { useState, type ReactNode } from "react";
import { useLocation } from "react-router";

import { useT } from "@/lib/i18n";

/** The key actions that carry a first-visit hint (#56). Copy: `tours.coach.<id>`. */
export type CoachMarkId = "addTeam" | "inviteCoach" | "goLive";

/** Dismissal id shared with the Get started card's "Hide all tips". */
export const coachMarkKey = (id: CoachMarkId) => `coach:${id}`;
const ALL = "tour:all";

/**
 * A coach mark (#56): a pulsing dot on a key action and a small hint under it with "Got it",
 * until the person dismisses it (or presses the action — the caller calls `useCoachMark().done`).
 * Never blocks: no overlay, no focus trap. Seen state is the person's server-side dismissals, so
 * it follows them across devices; "Hide all tips" on a Get started card turns these off too.
 */
export function CoachMark({
  id,
  children,
}: {
  id: CoachMarkId;
  /** The action; as a function it gets `done` to call when the action is pressed. */
  children: ReactNode | ((done: () => void) => ReactNode);
}) {
  const t = useT();
  const { show, done } = useCoachMark(id);
  const { pathname } = useLocation();
  // Pressing the action retires the hint, but the page behind the drawer it opens (a child route,
  // so this stays mounted) keeps its content until the person is back on the page (T16).
  const [pressedOn, setPressedOn] = useState<string | null>(null);
  const behindDrawer = pressedOn !== null && pathname !== pressedOn;
  const pressed = () => {
    setPressedOn(pathname);
    done();
  };
  const action =
    typeof children === "function" ? children(show ? pressed : () => undefined) : children;
  if (!show && !behindDrawer) return <>{action}</>;
  return (
    <span className="relative inline-flex max-sm:flex-1">
      {action}
      <span aria-hidden className="pointer-events-none absolute -end-1 -top-1 flex size-3">
        <span className="absolute inline-flex size-full rounded-full bg-accent opacity-75 motion-safe:animate-ping" />
        <span className="relative inline-flex size-3 rounded-full bg-accent" />
      </span>
      <span
        className="absolute end-0 top-full z-20 mt-2 w-64 rounded-lg border border-separator bg-overlay p-3 text-start shadow-overlay motion-overlay"
        role="note"
      >
        <span className="type-small block text-foreground">{t(`tours.coach.${id}`)}</span>
        <Button className="mt-2" size="sm" variant="secondary" onPress={done}>
          {t("tours.coach.gotIt")}
        </Button>
      </span>
    </span>
  );
}

/** Whether the hint for `id` shows, and `done()` to retire it. */
export function useCoachMark(id: CoachMarkId) {
  const dismissals = useDismissals();
  const key = coachMarkKey(id);
  const show = dismissals.ready && !dismissals.isDismissed(key) && !dismissals.isDismissed(ALL);
  return { show, done: () => void dismissals.dismiss(key) };
}
