/**
 * The "by Academorix" lockup a capability hero carries in place of its label (boards
 * LandModuleWebsites and LandModuleShop, canvas-v21-4; brand-family README: the stacked form,
 * outlined artwork, never retyped). The artwork is the brand family's own file
 * (`public/shots/tours-grow/lockup-<product>-<theme>.svg`, cropped to the board's box), one for each
 * theme: the name in the foreground ink, the slash in the mark colour. Server component; replace it
 * with the kit's family lockup once the kit has one.
 */
import { cn } from "@heroui/styles";
import Image from "next/image";

import type { GrowLockup as LockupId } from "@/lib/marketing/content";

/** The board's box for each lockup (px), the artwork's own proportions. */
const SIZE: Record<LockupId, { w: number; h: number }> = {
  sites: { w: 136, h: 60 },
  shop: { w: 126, h: 60 },
};

export function GrowLockup({
  lockup,
  label,
  className,
}: {
  lockup: LockupId;
  /** The accessible name, "Sites by Academorix". */
  label: string;
  className?: string;
}) {
  const { w, h } = SIZE[lockup];
  return (
    <span aria-label={label} className={cn("tg-lockup", className)} role="img">
      <Image
        alt=""
        className="dark:hidden"
        height={h}
        priority
        src={`/shots/tours-grow/lockup-${lockup}-light.svg`}
        unoptimized
        width={w}
      />
      <Image
        alt=""
        className="hidden dark:block"
        height={h}
        priority
        src={`/shots/tours-grow/lockup-${lockup}-dark.svg`}
        unoptimized
        width={w}
      />
    </span>
  );
}
