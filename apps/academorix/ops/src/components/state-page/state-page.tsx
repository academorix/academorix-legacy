import type { BrandIllustrationName } from "@academorix/brand/illustrations";
import { EmptyState } from "@heroui-pro/react/empty-state";
import type { AriaRole, ReactNode } from "react";

import { SpotIllustration } from "../spot-illustration/spot-illustration";

/*
 * The full-page state of the Ops console (apps/academorix/docs/src/internal/standards/ui.md, "Full-page states always carry a
 * brand illustration"): whatever takes the place of a whole page (the route error boundary, a page
 * that could not load) is the brand illustration, a heading, one line, then the actions. The drawing
 * is required and decorative (`aria-hidden`, no pointer events); it takes the theme's illustration
 * tokens and mirrors in right-to-left (`SpotIllustration`). `fullScreen` centres it on the bare page
 * background, for a screen with no shell around it.
 */
export function StatePage({
  illustration,
  title,
  body,
  actions,
  fullScreen = false,
  role,
}: {
  illustration: BrandIllustrationName;
  title: ReactNode;
  /** One line under the heading. */
  body?: ReactNode;
  /** At most one primary action, then the quiet ones. */
  actions?: ReactNode;
  fullScreen?: boolean;
  role?: AriaRole;
}) {
  const Heading = fullScreen ? "h1" : "h2";
  const state = (
    <EmptyState
      className={fullScreen ? "max-w-md" : "py-12"}
      data-state-page={illustration}
      role={fullScreen ? undefined : role}
    >
      <EmptyState.Header>
        <EmptyState.Media className="pointer-events-none select-none">
          <SpotIllustration className="mx-auto w-44" name={illustration} />
        </EmptyState.Media>
        <Heading className="empty-state__title type-h2">{title}</Heading>
        {body ? (
          <EmptyState.Description className="max-w-md text-pretty">{body}</EmptyState.Description>
        ) : null}
      </EmptyState.Header>
      {actions ? (
        <EmptyState.Content className="flex-row flex-wrap justify-center gap-2">
          {actions}
        </EmptyState.Content>
      ) : null}
    </EmptyState>
  );
  if (!fullScreen) return state;
  return (
    <div className="grid min-h-dvh place-items-center bg-background px-4" role={role}>
      {state}
    </div>
  );
}
