/**
 * The "by Academorix" lockup a capability hero carries in place of its label (board
 * LandModulePayments, canvas-v21-4; brand-family README: the stacked form, outlined artwork, never
 * retyped). The artwork is the brand family's own file, shipped by the kit in `public/brand/family/`
 * with its size in `kit/family-files.ts`, one file per theme (the name in the foreground ink, the
 * slash in the mark colour). The board crops the file's built-in clear space; `.run-lockup` does the
 * same with negative margins, so the box the page reserves is the artwork's own. Server component;
 * swap for the kit's `<FamilyLockup>` once the kit has one.
 */
import { cn } from "@heroui/styles";
import Image from "next/image";

import type { RunLockup as LockupId } from "@/lib/marketing/content";

import { FAMILY_FILES } from "../../kit/family-files";

export function RunLockup({
  lockup,
  label,
  className,
}: {
  lockup: LockupId;
  /** The accessible name, "Pay by Academorix". */
  label: string;
  className?: string;
}) {
  const [w, h] = FAMILY_FILES[`lockup-${lockup}-stacked-light`] ?? [194, 127];
  // The board draws the artwork at 0.75 px a unit (Pay: 120.6 px wide once cropped).
  const width = Math.round(w * 0.75);
  const height = Math.round(h * 0.75);
  return (
    <span aria-label={label} className={cn("run-lockup", className)} role="img">
      <Image
        alt=""
        className="dark:hidden"
        height={height}
        priority
        src={`/brand/family/lockup-${lockup}-stacked-light.svg`}
        unoptimized
        width={width}
      />
      <Image
        alt=""
        className="hidden dark:block"
        height={height}
        priority
        src={`/brand/family/lockup-${lockup}-stacked-dark.svg`}
        unoptimized
        width={width}
      />
    </span>
  );
}
