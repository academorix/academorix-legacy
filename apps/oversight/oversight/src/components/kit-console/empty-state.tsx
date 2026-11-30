// Local copy: to be replaced by the shared UI kit after launch (see apps/academorix/console/src/components/platform/empty-state.tsx)
import { EmptyState as HeroEmptyState } from "@heroui-pro/react/empty-state";
import type { ReactNode } from "react";

/*
 * Contextual empty state: what is empty (`title`), why it may be empty (`why`), and what the
 * person can do (`action`). An empty list is never an error and never "no access": those are
 * `ErrorState`.
 */
export function EmptyState({
  title,
  why,
  action,
  icon,
  className,
}: {
  title: string;
  why?: ReactNode;
  action?: ReactNode;
  /** A glyph above the title. */
  icon?: ReactNode;
  className?: string;
}) {
  return (
    <HeroEmptyState className={className ?? "py-12"} data-testid="empty-state">
      <HeroEmptyState.Header>
        {icon ? <HeroEmptyState.Media variant="icon">{icon}</HeroEmptyState.Media> : null}
        <HeroEmptyState.Title>{title}</HeroEmptyState.Title>
        {why ? <HeroEmptyState.Description>{why}</HeroEmptyState.Description> : null}
      </HeroEmptyState.Header>
      {action ? <HeroEmptyState.Content>{action}</HeroEmptyState.Content> : null}
    </HeroEmptyState>
  );
}
