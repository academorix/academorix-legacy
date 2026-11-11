import { EmptyState as HeroEmptyState } from "@heroui-pro/react/empty-state";
import type { ReactNode } from "react";

import { Pictogram, type PictogramName } from "@/components/dashboard/pictogram";
import { SpotIllustration, type SpotName } from "@/components/dashboard/spot-illustration";

/*
 * Contextual empty state (spec 051 D10, plan §83): what is empty (`title`), why it may be
 * empty (`why`), and what the person can do (`action`). An empty list is never an error and
 * never "no access" — those are ErrorState and the route gate.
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
    <HeroEmptyState className={className ?? "py-12"} data-testid="empty-state">
      <HeroEmptyState.Header>
        {illustration ? (
          <HeroEmptyState.Media>
            <SpotIllustration className="max-w-[168px]" name={illustration} />
          </HeroEmptyState.Media>
        ) : (
          <HeroEmptyState.Media variant="icon">
            {icon ?? <Pictogram name={pictogram ?? "report"} size={24} />}
          </HeroEmptyState.Media>
        )}
        <HeroEmptyState.Title>{title}</HeroEmptyState.Title>
        {why ? <HeroEmptyState.Description>{why}</HeroEmptyState.Description> : null}
      </HeroEmptyState.Header>
      {action ? <HeroEmptyState.Content>{action}</HeroEmptyState.Content> : null}
    </HeroEmptyState>
  );
}
