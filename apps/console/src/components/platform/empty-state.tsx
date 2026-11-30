/*
 * Contextual empty state (spec 051 D10, plan §83): the kit's `EmptyState`
 * (packages/figentra/console-kit, ACA-1292) with the console's brand pictures: a pictogram in the
 * icon well by default, or a spot illustration. An empty list is never an error and never
 * "no access": those are ErrorState and the route gate.
 */
import { EmptyState as KitEmptyState } from "@academorix/console-kit";
import type { ReactNode } from "react";

import { Pictogram, type PictogramName } from "@/components/dashboard/pictogram";
import { SpotIllustration, type SpotName } from "@/components/dashboard/spot-illustration";

/**
 * The console's empty state.
 *
 * @param props.title - what is empty
 * @param props.why - why it may be empty
 * @param props.action - what the person can do
 * @param props.pictogram - the brand pictogram in the icon well ("report" by default)
 * @param props.illustration - a brand spot illustration instead of the pictogram
 * @param props.icon - a glyph when no brand pictogram fits; wins over `pictogram`
 * @param props.className - replaces the default vertical padding
 */
export function EmptyState({
  title,
  why,
  action,
  pictogram,
  illustration,
  icon,
  className,
}: {
  title: string;
  why?: ReactNode;
  action?: ReactNode;
  pictogram?: PictogramName;
  /** A brand spot illustration instead of the pictogram (first run, payments, schedule…). */
  illustration?: SpotName;
  /** A glyph when no brand pictogram fits (e.g. the sandbox flask); wins over `pictogram`. */
  icon?: ReactNode;
  className?: string;
}) {
  return (
    <KitEmptyState
      action={action}
      className={className}
      icon={icon ?? <Pictogram name={pictogram ?? "report"} size={24} />}
      media={
        illustration ? (
          <SpotIllustration className="max-w-[168px]" name={illustration} />
        ) : undefined
      }
      title={title}
      why={why}
    />
  );
}
