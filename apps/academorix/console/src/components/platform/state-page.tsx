import { EmptyState as HeroEmptyState } from "@heroui-pro/react/empty-state";
import { clsx } from "clsx";
import type { AriaRole, ReactNode } from "react";

import { SpotIllustration, type SpotName } from "@/components/dashboard/spot-illustration";

/*
 * The full-page state (apps/academorix/docs/src/internal/standards/ui.md, "Full-page states always carry a brand illustration"):
 * whatever takes the place of a whole page (not found, something went wrong, no access, module off,
 * update required, maintenance, offline, suspended) is this one component: the brand illustration,
 * a heading, one line, then the actions. The drawing is required and decorative (`aria-hidden`, no
 * pointer events): the heading and the line carry the meaning. It takes the theme's illustration
 * tokens and mirrors in right-to-left layouts (`SpotIllustration`).
 *
 * `fullScreen` centres it on the page background with no shell around it (the screens before the
 * session or i18n are mounted, the route error boundary); otherwise it sits in the page body under
 * the page header. An inline empty list stays `EmptyState`.
 */
export function StatePage({
  illustration,
  title,
  body,
  actions,
  fullScreen = false,
  level,
  role,
  className,
  testId,
  children,
}: {
  /** The brand drawing (ui.md, the nearest-drawing table when the set has no subject of its own). */
  illustration: SpotName;
  title: ReactNode;
  /** One line under the heading. */
  body?: ReactNode;
  /** At most one primary action, then the quiet ones. */
  actions?: ReactNode;
  /** Centred on the bare page background, for a screen with no shell. */
  fullScreen?: boolean;
  /** The heading level: 1 on a full screen, 2 under a page header. */
  level?: 1 | 2;
  role?: AriaRole;
  className?: string;
  testId?: string;
  /** Drawn under the actions (a second language, a reference to quote). */
  children?: ReactNode;
}) {
  const Heading = (level ?? (fullScreen ? 1 : 2)) === 1 ? "h1" : "h2";
  const state = (
    <HeroEmptyState
      className={clsx(fullScreen ? "max-w-md" : "py-12", className)}
      data-state-page={illustration}
      data-testid={testId}
      role={fullScreen ? undefined : role}
    >
      <HeroEmptyState.Header>
        <HeroEmptyState.Media className="pointer-events-none select-none">
          <SpotIllustration className="mx-auto max-w-[200px]" name={illustration} />
        </HeroEmptyState.Media>
        <Heading className="empty-state__title type-h2">{title}</Heading>
        {body ? (
          <HeroEmptyState.Description className="max-w-md text-pretty">
            {body}
          </HeroEmptyState.Description>
        ) : null}
      </HeroEmptyState.Header>
      {actions ? (
        <HeroEmptyState.Content className="flex-row flex-wrap justify-center gap-2">
          {actions}
        </HeroEmptyState.Content>
      ) : null}
      {children}
    </HeroEmptyState>
  );
  if (!fullScreen) return state;
  return (
    <div className="grid min-h-dvh place-items-center bg-background px-4" role={role}>
      {state}
    </div>
  );
}
