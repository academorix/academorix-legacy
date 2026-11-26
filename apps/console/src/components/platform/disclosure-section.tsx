import { Disclosure } from "@heroui/react";
import { clsx } from "clsx";
import type { ReactNode } from "react";

/*
 * DisclosureSection — a bordered section that opens and closes under a header, with optional
 * actions beside the header (never inside the toggle): one sport of a team template ("Football ·
 * 3 teams", Use suggested / All / None). HeroUI `Disclosure`: the header is a heading holding a
 * real button (`aria-expanded`, `aria-controls` wired by React Aria), the chevron turns, the panel
 * animates its height (none under reduced motion). Controlled (`isExpanded` + `onExpandedChange`)
 * or not (`defaultExpanded`). Screens use this, never a hand-made `aria-expanded` button.
 */
export function DisclosureSection({
  title,
  actions,
  isExpanded,
  defaultExpanded,
  onExpandedChange,
  headingLevel = 3,
  children,
  className,
}: {
  /** The header text inside the toggle (name, then a muted summary). */
  title: ReactNode;
  /** Buttons beside the header (they never toggle the section). */
  actions?: ReactNode;
  isExpanded?: boolean;
  defaultExpanded?: boolean;
  onExpandedChange?: (expanded: boolean) => void;
  headingLevel?: 2 | 3 | 4;
  children: ReactNode;
  className?: string;
}) {
  return (
    <Disclosure
      className={clsx("rounded-surface border border-separator", className)}
      defaultExpanded={defaultExpanded}
      isExpanded={isExpanded}
      onExpandedChange={onExpandedChange}
    >
      <div className="flex items-center gap-1 p-1.5">
        <Disclosure.Heading className="flex min-w-0 flex-1" level={headingLevel}>
          <Disclosure.Trigger className="flex min-h-9 w-full min-w-0 items-center gap-2 rounded-control px-2 text-start">
            <Disclosure.Indicator className="ms-0" />
            {title}
          </Disclosure.Trigger>
        </Disclosure.Heading>
        {actions}
      </div>
      <Disclosure.Content>
        <Disclosure.Body className="px-1 pt-0 pb-1">{children}</Disclosure.Body>
      </Disclosure.Content>
    </Disclosure>
  );
}

/*
 * InlineDisclosure — a quiet "Show as table" style toggle: a text trigger with a turning chevron
 * and the content under it, no border. Replaces the raw `<details>/<summary>`: HeroUI
 * `Disclosure` gives the real button (`aria-expanded`, `aria-controls`), the focus ring and the
 * keyboard handling. Controlled or `defaultExpanded`.
 */
export function InlineDisclosure({
  label,
  defaultExpanded,
  headingLevel = 3,
  triggerClassName,
  children,
  className,
}: {
  label: ReactNode;
  defaultExpanded?: boolean;
  headingLevel?: 2 | 3 | 4;
  /** Extra classes for the trigger text (colour, weight). Defaults to muted. */
  triggerClassName?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <Disclosure className={className} defaultExpanded={defaultExpanded}>
      <Disclosure.Heading level={headingLevel}>
        <Disclosure.Trigger
          className={clsx(
            "inline-flex min-h-6 items-center gap-1 rounded-control type-small hover:text-foreground focus-visible:outline-2 focus-visible:outline-focus",
            triggerClassName ?? "text-muted",
          )}
        >
          <Disclosure.Indicator className="ms-0 size-3.5" />
          {label}
        </Disclosure.Trigger>
      </Disclosure.Heading>
      <Disclosure.Content>
        <Disclosure.Body className="p-0">{children}</Disclosure.Body>
      </Disclosure.Content>
    </Disclosure>
  );
}
