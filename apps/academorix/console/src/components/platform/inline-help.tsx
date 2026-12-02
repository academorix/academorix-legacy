import { CircleInfo, Lock } from "@gravity-ui/icons";
import { Button, Link, Popover } from "@heroui/react";
import { clsx } from "clsx";
import { useState, type ReactNode } from "react";

import { Pictogram } from "@/components/dashboard/pictogram";
import { useI18n } from "@/components/i18n/i18n";

import { helpButtonNames } from "./inline-help-model";

/*
 * InlineHelp — the one "label + help" primitive (apps/academorix/docs/src/internal/standards/ui.md "Inline help"). A 16px
 * muted ⓘ button that sits right after the label text of the field or section it explains
 * (same line, after it in RTL reading order too) and opens a small brand card: the title, what
 * it is, what it changes, an example and a "Learn more". Everything but the title is optional.
 * `LabelWithHelp` renders a section title / label with the button attached; `InlineHelp` alone
 * is for labels another control renders (see `LabelAdornment` in dashboard/help).
 */

export interface InlineHelpContent {
  /** One or two sentences: what the field or section is. */
  whatItIs?: ReactNode;
  /** What choosing a value changes ("Sets your currency and tax."). */
  whatItChanges?: ReactNode;
  /** An example or recommended value. */
  example?: ReactNode;
  /** The "Learn more" action: a link, or a handler that opens richer help. */
  learnMore?: { href: string } | { onPress: () => void };
  /** Extra rows under the content (defaults, limits, a replay button). */
  extra?: ReactNode;
}

/**
 * The one "i" button (the only place the info icon is drawn): the trigger of InlineHelp and of
 * the page info card. Put it straight inside a Popover; the popover opens from it.
 */
export function InfoButton({
  label,
  name,
  description,
  className,
  testId,
  cue,
  cueLabel,
}: {
  /** What the help is about: names the button ("About <label>"). */
  label: string;
  /** A name that replaces "About <label>" (ACA-2000: see `InlineHelp`'s `buttonName`). */
  name?: string;
  /** Announced after the name; carries the label when `name` replaces it. */
  description?: string;
  className?: string;
  testId?: string;
  /** Something new waits in the card (page tips): a `mark` dot, and `cueLabel` joins the name. */
  cue?: boolean;
  cueLabel?: string;
}) {
  const { t } = useI18n();
  const base = name ?? t("platform.help.about", { label });
  return (
    <Button
      isIconOnly
      aria-description={description}
      aria-label={cue && cueLabel ? `${base}, ${cueLabel}` : base}
      className={clsx(
        "relative inline-flex size-5 min-h-0 min-w-5 shrink-0 rounded-control p-0 align-middle text-muted",
        className,
      )}
      data-testid={testId}
      size="sm"
      variant="ghost"
    >
      <CircleInfo aria-hidden className="size-4" />
      {cue ? (
        <span
          aria-hidden
          className="absolute -end-0.5 -top-0.5 size-2 rounded-full bg-mark"
          data-testid="info-button-cue"
        />
      ) : null}
    </Button>
  );
}

export function InlineHelp({
  label,
  buttonName,
  className,
  testId = "inline-help-button",
  whatItIs,
  whatItChanges,
  example,
  learnMore,
  extra,
  cue,
  cueLabel,
  onOpen,
}: InlineHelpContent & {
  /** A dot on the button and words in its name: something new waits in the card. */
  cue?: boolean;
  cueLabel?: string;
  /** Called each time the card opens. */
  onOpen?: () => void;
  /** The field's or section's visible label — names the button and titles the card. */
  label: string;
  /**
   * A name for the button that does not repeat the label. A field's ⓘ sits next to the field's own
   * control, and a name that carries the label ("About Repeats") also matches a query for the
   * control ("Repeats"), so two buttons answered to one name (ACA-2000). With it the button is
   * named by this text and the label goes in its description, so it is still announced as
   * belonging to the field.
   */
  buttonName?: string;
  className?: string;
  testId?: string;
}) {
  const { t } = useI18n();
  const [isOpen, setOpen] = useState(false);
  const names = helpButtonNames({ label, about: t("platform.help.about", { label }), buttonName });
  return (
    <Popover
      isOpen={isOpen}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) onOpen?.();
      }}
    >
      <InfoButton
        className={className}
        cue={cue}
        cueLabel={cueLabel}
        description={names.description}
        label={label}
        name={names.name}
        testId={testId}
      />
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
                className="grid size-7 shrink-0 place-items-center rounded-surface bg-accent-soft text-accent-soft-foreground"
                data-testid="inline-help-pictogram"
              >
                <Pictogram name="ui-info" size={16} />
              </span>
              <Popover.Heading className="type-h3 min-w-0 leading-tight">{label}</Popover.Heading>
            </div>
            {whatItIs ? <p className="type-small">{whatItIs}</p> : null}
            {whatItChanges ? (
              <div className="type-small">
                <p className="type-caption font-semibold text-muted">
                  {t("platform.help.changes")}
                </p>
                <p>{whatItChanges}</p>
              </div>
            ) : null}
            {example ? (
              <div className="type-small">
                <p className="type-caption font-semibold text-muted">
                  {t("platform.help.example")}
                </p>
                <p>{example}</p>
              </div>
            ) : null}
            {extra}
            {learnMore && "href" in learnMore ? (
              <Link
                className="type-small font-medium"
                href={learnMore.href}
                rel="noreferrer"
                target="_blank"
              >
                {t("platform.help.learnMore")}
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
                {t("platform.help.learnMore")}
              </Button>
            ) : null}
          </div>
        </Popover.Dialog>
      </Popover.Content>
    </Popover>
  );
}

/**
 * "Why is this locked?" (apps/academorix/docs/src/internal/standards/ui.md, "Inline help"; backlog S13): the lock beside a row
 * or value the person can't change. Same button and card as `InlineHelp`; the card's title says
 * the state ("Always on") and the body gives the reason the server sent.
 */
export function LockedReason({
  label,
  title,
  reason,
  className,
  testId = "locked-reason-button",
}: {
  /** What is locked (the row's visible label) — names the button. */
  label: string;
  /** The state, e.g. "Always on". */
  title: string;
  /** Why it is locked, from the server when it gives one. */
  reason: ReactNode;
  className?: string;
  testId?: string;
}) {
  const { t } = useI18n();
  return (
    <Popover>
      <Button
        isIconOnly
        aria-label={t("platform.help.lockedWhy", { label })}
        className={clsx(
          "inline-flex size-5 min-h-0 min-w-5 shrink-0 rounded-control p-0 align-middle text-muted",
          className,
        )}
        data-testid={testId}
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
            <Popover.Heading className="type-title leading-tight">{title}</Popover.Heading>
            <p className="type-small">{reason}</p>
          </div>
        </Popover.Dialog>
      </Popover.Content>
    </Popover>
  );
}

/** A label or section title with its help button right after the text, on the same line. */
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
  const hasHelp = help && Object.values(help).some(Boolean);
  return (
    <Tag className={clsx("inline-flex max-w-full items-center gap-1.5", className)} id={id}>
      <span className="min-w-0">{label}</span>
      {hasHelp ? <InlineHelp label={label} {...help} /> : null}
    </Tag>
  );
}
