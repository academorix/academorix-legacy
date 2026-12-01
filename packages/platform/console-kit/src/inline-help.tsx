/*
 * InlineHelp: the one "label + help" primitive (apps/academorix/docs/src/internal/standards/ui.md 5a "Inline help"). A 16px
 * muted info button that sits right after the label text of the field, figure or section it
 * explains (same line, after it in RTL reading order too) and opens a small card: the title,
 * what it is, what it changes, an example and a "Learn more". Everything but the title is
 * optional. `LabelWithHelp` renders a label with the button attached; `LockedReason` is the same
 * button and card for "why is this locked?". A bare Tooltip with an info icon is not allowed.
 * Words come from `ConsoleKitProvider`. Moved from
 * apps/oversight/oversight/src/components/kit-console/inline-help.tsx (ACA-1292).
 */
import { ArrowRight, CircleInfo, Lock } from "@gravity-ui/icons";
import { Button, Link, Popover } from "@heroui/react";
import { clsx } from "clsx";
import { useState, type ReactNode } from "react";

import { useKitText } from "./kit-text";

/** What an inline help card says, beyond its title. */
export interface InlineHelpContent {
  /** One or two sentences: what the field or section is. */
  whatItIs?: ReactNode;
  /** What choosing a value changes. */
  whatItChanges?: ReactNode;
  /** An example or recommended value. */
  example?: ReactNode;
  /** The "Learn more" action: an address in the app, or a handler that opens richer help. */
  learnMore?: { href: string } | { onPress: () => void };
  /** Extra rows under the content. */
  extra?: ReactNode;
}

const TRIGGER =
  "inline-flex size-5 min-h-0 min-w-5 shrink-0 rounded-control p-0 align-middle text-muted";

/**
 * The info button and its card.
 *
 * @param props.label - the field's or section's visible label: names the button and titles the card
 * @param props.className - extra classes for the button
 */
export function InlineHelp({
  label,
  className,
  whatItIs,
  whatItChanges,
  example,
  learnMore,
  extra,
}: InlineHelpContent & {
  /** The field's or section's visible label: names the button and titles the card. */
  label: string;
  className?: string;
}) {
  const text = useKitText();
  const [isOpen, setOpen] = useState(false);
  return (
    <Popover isOpen={isOpen} onOpenChange={setOpen}>
      <Button
        isIconOnly
        aria-label={text.helpAbout(label)}
        className={clsx(TRIGGER, className)}
        size="sm"
        variant="ghost"
      >
        <CircleInfo aria-hidden className="size-4" />
      </Button>
      <Popover.Content
        className="w-80 max-w-[calc(100vw-2rem)] overflow-hidden p-0"
        placement="top"
      >
        <Popover.Dialog aria-label={label} className="flex outline-none">
          <span aria-hidden className="w-1 shrink-0 self-stretch bg-accent" />
          <div className="min-w-0 flex-1 space-y-2 p-3">
            <div className="flex items-center gap-2">
              <span
                aria-hidden
                className="grid size-7 shrink-0 place-items-center rounded-control bg-accent-soft text-accent-soft-foreground"
              >
                <CircleInfo className="size-4" />
              </span>
              <Popover.Heading className="type-section-title min-w-0 text-base leading-tight">
                {label}
              </Popover.Heading>
            </div>
            {whatItIs ? <p className="text-sm">{whatItIs}</p> : null}
            {whatItChanges ? (
              <div className="text-sm">
                <p className="text-xs font-semibold text-muted">{text.helpChanges}</p>
                <p>{whatItChanges}</p>
              </div>
            ) : null}
            {example ? (
              <div className="text-sm">
                <p className="text-xs font-semibold text-muted">{text.helpExample}</p>
                <p>{example}</p>
              </div>
            ) : null}
            {extra}
            {learnMore && "href" in learnMore ? (
              <Link
                className="inline-flex items-center gap-1 text-sm font-medium no-underline"
                href={learnMore.href}
              >
                {text.helpLearnMore}
                <ArrowRight aria-hidden className="size-3.5 shrink-0 rtl:-scale-x-100" />
              </Link>
            ) : learnMore ? (
              <Button
                className="-ms-2"
                size="sm"
                variant="ghost"
                onPress={() => {
                  setOpen(false);
                  learnMore.onPress();
                }}
              >
                {text.helpLearnMore}
              </Button>
            ) : null}
          </div>
        </Popover.Dialog>
      </Popover.Content>
    </Popover>
  );
}

/**
 * "Why is this locked?": the lock beside a control or a value the person can't use or change (a
 * disabled button, a step the server does not allow yet). Same button and card as `InlineHelp`;
 * the card's title says the state and the body gives the reason the server sent.
 *
 * @param props.label - what is locked (the control's visible label): names the button
 * @param props.title - the state, e.g. "Not available yet"
 * @param props.reason - why it is locked, from the server when it gives one
 * @param props.className - extra classes for the button
 */
export function LockedReason({
  label,
  title,
  reason,
  className,
}: {
  label: string;
  title: string;
  reason: ReactNode;
  className?: string;
}) {
  const text = useKitText();
  return (
    <Popover>
      <Button
        isIconOnly
        aria-label={text.lockedWhy(label)}
        className={clsx(TRIGGER, className)}
        size="sm"
        variant="ghost"
      >
        <Lock aria-hidden className="size-3.5" />
      </Button>
      <Popover.Content
        className="w-72 max-w-[calc(100vw-2rem)] overflow-hidden p-0"
        placement="top"
      >
        <Popover.Dialog aria-label={title} className="flex outline-none">
          <span aria-hidden className="w-1 shrink-0 self-stretch bg-accent" />
          <div className="min-w-0 flex-1 space-y-2 p-3">
            <Popover.Heading className="type-section-title leading-tight">{title}</Popover.Heading>
            <div className="text-sm">{reason}</div>
          </div>
        </Popover.Dialog>
      </Popover.Content>
    </Popover>
  );
}

/**
 * Whether a help card has anything to say (a label with an empty card draws no button).
 *
 * @param help - the card's content
 * @returns true when one of its parts is set
 */
export function hasHelp(help: InlineHelpContent | undefined): help is InlineHelpContent {
  return Boolean(help && Object.values(help).some(Boolean));
}

/**
 * A label or section title with its help button right after the text, on the same line.
 *
 * @param props.label - the words
 * @param props.as - the element (a span by default)
 * @param props.help - the card; nothing renders beside the label without content
 */
export function LabelWithHelp({
  label,
  as: Tag = "span",
  id,
  className,
  help,
}: {
  label: string;
  as?: "span" | "h2" | "h3" | "p" | "legend";
  id?: string;
  className?: string;
  /** Nothing renders beside the label without content. */
  help?: InlineHelpContent;
}) {
  return (
    <Tag className={clsx("inline-flex max-w-full items-center gap-1.5", className)} id={id}>
      <span className="min-w-0">{label}</span>
      {hasHelp(help) ? <InlineHelp label={label} {...help} /> : null}
    </Tag>
  );
}
