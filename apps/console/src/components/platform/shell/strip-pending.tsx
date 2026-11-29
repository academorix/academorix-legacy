import { Skeleton } from "@heroui/react";
import { useState, type ReactNode } from "react";

/*
 * A banner in the app strip's slot keeps its box for the page visit (ui.md "The app strip: one
 * slot, most severe first", 5g.13). The slot is decided before the visit paints (a repeat visit
 * paints the kept answer at once), but the query cache is not kept between visits, so the banner's
 * own read is usually still out on that first paint. So a banner the slot holds:
 *
 *   - paints its pending shape while its read is out: the same frame, controls and lines as the
 *     banner, its words under a skeleton, nothing reachable (`pending`);
 *   - paints itself once its read answers that it shows (`show`);
 *   - keeps the same box, empty and hidden, for the rest of the visit when its first answer is that
 *     it should not show (`kept`): nothing moves after paint, and the answer kept on the device is
 *     corrected for the next visit (`strip-state.tsx`);
 *   - leaves when what it said stops being true after it showed (`none`): the person dismissed it
 *     or removed the sample data (ui.md: "A strip leaves when what it says stops being true").
 *
 * Outside the slot (the old shell stacks the banners) a banner shows or is absent, as before.
 */

/** What a banner's own read says: still out, show, or do not show. */
export type BannerRead = "pending" | "show" | "hide";
export type StripShape = "pending" | "show" | "kept" | "none";

/** How a banner paints this render, given whether the slot holds it and what its read says. */
export function useStripShape(slotted: boolean, read: BannerRead): StripShape {
  const [shown, setShown] = useState(false);
  if (read === "show" && !shown) setShown(true);
  if (!slotted) return read === "show" ? "show" : "none";
  if (read === "show") return "show";
  if (read === "pending") return "pending";
  return shown ? "none" : "kept";
}

/**
 * The banner's box without the banner: `children` is the banner's frame with its controls and a
 * `StripWords` body. Pending, it is busy and inert (as `PageHeaderHold`); kept, it is hidden as well
 * and the box stays.
 */
export function StripHold({ shape, children }: { shape: "pending" | "kept"; children: ReactNode }) {
  const pending = shape === "pending";
  return (
    <div
      inert
      aria-busy={pending ? true : undefined}
      aria-hidden={pending ? undefined : true}
      className={pending ? undefined : "invisible"}
      data-strip-shape={shape}
    >
      {children}
    </div>
  );
}

/**
 * The banner's words, invisible so their lines set the height at every width, under a skeleton.
 */
export function StripWords({ children }: { children: ReactNode }) {
  return (
    <span className="relative block">
      <span className="invisible">{children}</span>
      <Skeleton className="absolute inset-x-0 inset-y-0.5 rounded-control" />
    </span>
  );
}
