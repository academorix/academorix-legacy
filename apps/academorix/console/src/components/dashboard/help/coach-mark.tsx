import { useDismissals } from "@academorix/api/react";
import { useState, type ReactNode } from "react";
import { useLocation } from "react-router";

import { guideAttrs } from "@/components/platform/guide-anchor";
import { useT } from "@/components/i18n/i18n";
import { GuideBubble } from "@/components/walkthroughs/guide-player";
import { Mark } from "@/components/platform/mark";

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
 * The hint is the guide player's bubble (walkthroughs/guide-player.tsx `GuideBubble`, inline), so
 * coach marks, the welcome tour, stories and AI guides read and behave the same.
 */
export function CoachMark({
  id,
  guideId,
  children,
}: {
  id: CoachMarkId;
  /** The action's guide anchor, when the action itself has none (plan §15). */
  guideId?: string;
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
  if (!show && !behindDrawer)
    return guideId ? (
      <span className="inline-flex max-sm:flex-1" {...guideAttrs(guideId)}>
        {action}
      </span>
    ) : (
      action
    );
  return (
    <div className="relative inline-flex max-sm:flex-1" {...guideAttrs(guideId)}>
      {action}
      <span aria-hidden className="pointer-events-none absolute -end-1 -top-1 flex size-3">
        <Mark className="absolute inline-flex size-full bg-accent opacity-75 motion-safe:animate-ping" />
        <Mark className="relative inline-flex size-3 bg-accent" />
      </span>
      <GuideBubble
        inline
        body={t(`tours.coach.${id}`)}
        index={0}
        labels={{
          back: "",
          next: "",
          later: "",
          done: t("tours.coach.gotIt"),
          progress: () => "",
        }}
        title={t(`tours.coach.${id}`)}
        total={1}
        onLater={done}
        onNext={done}
      />
    </div>
  );
}

/** Whether the hint for `id` shows, and `done()` to retire it. */
export function useCoachMark(id: CoachMarkId) {
  const dismissals = useDismissals();
  const key = coachMarkKey(id);
  const show = dismissals.ready && !dismissals.isDismissed(key) && !dismissals.isDismissed(ALL);
  return { show, done: () => void dismissals.dismiss(key) };
}
