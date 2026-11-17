/*
 * The family Home's decisions, pure (no React) so they are tested without React Native: which top
 * block shows (the poster for the soonest session, or a tone pool when none is coming), whether
 * the poster carries the one accent action, whose reply is still owed, and which blocks show.
 * Loading, offline and error come from `queryView` (via `QueryState`), not from here.
 */
import type { ScheduledEvent } from "@academorix/domain";

import { rsvpOpen } from "./rsvp-open";

/** The slice of a child the decisions read (a `ChildSummary` fits). */
export interface HomeChild {
  athlete: { id: string };
  nextEvent: {
    event: Pick<ScheduledEvent, "status" | "startsAt">;
    mine: readonly { status: string }[];
  } | null;
}

/** The soonest next session across the family's children, with the child it belongs to. */
export function soonestNext<C extends HomeChild>(children: readonly C[]): C | null {
  let best: { child: C; startsAt: string } | null = null;
  for (const child of children) {
    const e = child.nextEvent?.event;
    if (!e) continue;
    if (!best || e.startsAt < best.startsAt) best = { child, startsAt: e.startsAt };
  }
  return best?.child ?? null;
}

export function familyHomeModel<C extends HomeChild>(children: readonly C[]) {
  // One volt action per view: the first reply still owed gets the volt "Going".
  const replyChild = children.find(
    (c) =>
      c.nextEvent &&
      rsvpOpen(c.nextEvent.event) &&
      c.nextEvent.mine.some((r) => r.status === "pending"),
  )?.athlete.id;
  const posterChild = soonestNext(children);
  return {
    single: children.length === 1,
    /** No children linked: the empty state replaces the cards, and the AI card is hidden. */
    empty: children.length === 0,
    replyChild,
    posterChild,
    /** The top block: the poster, or the tone pool behind the header when no session is coming. */
    top: posterChild ? ("poster" as const) : ("glow" as const),
    /** The poster's one accent action shows only when no reply is waiting. */
    posterWithAction: replyChild === undefined,
    /** The AI card names the children up to two, then says "this week" for more. */
    aiTitle: children.length <= 2 ? ("names" as const) : ("many" as const),
    /** The "Going" button is volt only for the child whose reply is owed. */
    emphasis: (id: string) => (id === replyChild ? ("primary" as const) : ("neutral" as const)),
  };
}
