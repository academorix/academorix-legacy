/*
 * Contextual empty state (spec 051 D10): what is empty (`title`), why it may be empty (`why`), and
 * what the person can do (`action`). An empty list is never an error and never "no access": those
 * are the error state and the route gate. Moved from apps/academorix/console/src/components/platform/empty-state.tsx
 * and apps/oversight/oversight/src/components/kit-console/empty-state.tsx (ACA-1292); the console keeps its
 * brand pictogram and spot illustration choice as a thin wrapper over this.
 */
import { EmptyState as HeroEmptyState } from "@heroui-pro/react/empty-state";
import type { ReactNode } from "react";

/**
 * The empty state of a list, a panel or a page.
 *
 * @param props.title - what is empty
 * @param props.why - why it may be empty
 * @param props.action - what the person can do (one button or link)
 * @param props.icon - a glyph above the title, in the icon well
 * @param props.media - a larger picture above the title instead of the icon well (a spot
 *   illustration); wins over `icon`
 * @param props.className - replaces the default vertical padding
 */
export function EmptyState({
  title,
  why,
  action,
  icon,
  media,
  className,
}: {
  title: string;
  why?: ReactNode;
  action?: ReactNode;
  /** A glyph above the title, in the icon well. */
  icon?: ReactNode;
  /** A larger picture above the title (a spot illustration); wins over `icon`. */
  media?: ReactNode;
  className?: string;
}) {
  return (
    <HeroEmptyState className={className ?? "py-12"} data-testid="empty-state">
      <HeroEmptyState.Header>
        {media ? (
          <HeroEmptyState.Media>{media}</HeroEmptyState.Media>
        ) : icon ? (
          <HeroEmptyState.Media variant="icon">{icon}</HeroEmptyState.Media>
        ) : null}
        <HeroEmptyState.Title>{title}</HeroEmptyState.Title>
        {why ? <HeroEmptyState.Description>{why}</HeroEmptyState.Description> : null}
      </HeroEmptyState.Header>
      {action ? <HeroEmptyState.Content>{action}</HeroEmptyState.Content> : null}
    </HeroEmptyState>
  );
}
