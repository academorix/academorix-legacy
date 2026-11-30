"use client";

/**
 * The phone's "More" fold for a band of words beside a picture (ACA-2364, CTO 26 Nov: picture
 * first, one short line and a More tap). On a phone with script on, the band shows its picture, its
 * title and the first two lines of its lead; the points, notes and checks wait behind "More".
 *
 * The HTML is the open band. `styles/land/phone/home-fold.css` folds it only on a phone and only
 * where the button can work (`@media (scripting: enabled)`), so wider screens, no script, print and
 * browsers without the `scripting` feature show every word, and nothing is ever blank on scroll.
 * The folded words stay in the document (only hidden from view), the button names its band through
 * `aria-describedby` (the band's heading) and says whether it is open (`aria-expanded`).
 *
 *   <PhoneFold describedBy={`${id}-heading`} lead={<p>…</p>} less="Show less" more="More">
 *     <ul>…</ul>
 *   </PhoneFold>
 */
import { ChevronDown } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { Children, useId, useState, type ReactNode } from "react";

export function PhoneFold({
  lead,
  children,
  more,
  less,
  describedBy,
}: {
  /** The one short line a phone shows closed (clamped to two lines); the band's lede. */
  lead: ReactNode;
  /** The rest of the band's words, shown on "More". */
  children?: ReactNode;
  /** The button's words while closed ("More"). */
  more: string;
  /** The button's words while open ("Show less"). */
  less: string;
  /** Id of the band's heading, so the button reads "More, <heading>". */
  describedBy?: string;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const hasRest = Children.toArray(children).length > 0;
  // Nothing to fold: the lead alone, as the band always showed it.
  if (!lead || !hasRest) {
    return (
      <>
        {lead}
        {children}
      </>
    );
  }
  return (
    <>
      <div
        className="home-fold flex w-full flex-col items-start gap-4"
        data-open={open || undefined}
        id={id}
      >
        <div className="home-fold-lead w-full">{lead}</div>
        {children}
      </div>
      <Button
        aria-controls={id}
        aria-describedby={describedBy}
        aria-expanded={open}
        className="home-fold-btn"
        size="sm"
        variant="ghost"
        onPress={() => setOpen((o) => !o)}
      >
        {open ? less : more}
        <ChevronDown aria-hidden="true" className="home-fold-chev size-4" />
      </Button>
    </>
  );
}
