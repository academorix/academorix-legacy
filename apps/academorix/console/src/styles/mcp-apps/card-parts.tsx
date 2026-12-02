/**
 * Academorix file contract:
 * Purpose: the small parts the cards inside outside assistants draw (ACA-2727, ACA-2863): a heading, running text, a
 *          chip, a notice, a figure and a band of figures, each on HeroUI v3 and in the console's theme.
 * Boundary: presentation only; no state, no words of its own (the card passes every string in). Copied from Stackra's
 *           web parts under ADR 0052 (copy, don't depend) and cut to what the cards use; see NOTICE in this folder.
 * Runtime: browser (a card's sandboxed frame)
 * Governing contract: ADR 0052 decisions 2 and 3; apps/academorix/docs/src/internal/standards/ui.md "Cards inside outside assistants".
 */
import { Alert, Card, Chip as HeroChip, Typography, cn } from "@heroui/react";
import type { ReactElement, ReactNode } from "react";

/** The looks of running text: the theme's body steps. */
const TEXT_TYPE = Object.freeze({ body: "body", small: "body-sm", caption: "body-xs" } as const);

/** The text types a card draws. */
export type CardTextType = keyof typeof TEXT_TYPE;

/** The tones a card's text, chips and notices take. */
export type CardTone = "default" | "muted" | "accent" | "success" | "warning" | "danger";

/** Props of {@link Text}. */
export interface TextProps {
  /** The step of the type scale; `body` when left out. */
  type?: CardTextType;
  /** `muted` for secondary text; `default` when left out. */
  tone?: "default" | "muted";
  /** The element drawn: `p` (the default) for a paragraph, `span` inside a sentence or a row. */
  elementType?: "p" | "span" | "div";
  /** The ARIA role of the text, for a status line. */
  role?: "status";
  /** Extra classes. */
  className?: string;
  /** The text. */
  children: ReactNode;
}

/**
 * Running text in the theme's type scale, on HeroUI's Typography.
 *
 * @param props - the text, its step and tone
 * @returns the text element
 */
export function Text({
  type = "body",
  tone = "default",
  elementType,
  role,
  className,
  children,
}: TextProps): ReactElement {
  return (
    <Typography
      type={TEXT_TYPE[type]}
      color={tone === "muted" ? "muted" : "default"}
      align="start"
      truncate={false}
      {...(className ? { className } : {})}
      // The element goes through the `elementType` HeroUI hands to React Aria's Text (its props type leaves it out).
      {...(elementType ? ({ elementType } as object) : {})}
      {...(role ? { role } : {})}
    >
      {children}
    </Typography>
  );
}

/** Props of {@link Heading}. */
export interface HeadingProps {
  /** The place in the document outline, and the element (`h1` to `h6`). */
  level: 1 | 2 | 3 | 4 | 5 | 6;
  /** The look; the level's own when left out. */
  type?: "h1" | "h2" | "h3" | "h4" | "h5" | "h6";
  /** Extra classes. */
  className?: string;
  /** The heading text. */
  children: ReactNode;
}

/**
 * A heading: `level` is its place in the outline and its element, `type` its look.
 *
 * @param props - the level, look and text
 * @returns the heading element
 */
export function Heading({
  level,
  type = `h${level}`,
  className,
  children,
}: HeadingProps): ReactElement {
  return (
    <Typography
      type={type}
      color="default"
      align="start"
      truncate={false}
      {...(className ? { className } : {})}
      // The level's element through React Aria's Text, so HeroUI's classes stay on it and the look is `type`'s.
      {...({ elementType: `h${level}` } as object)}
    >
      {children}
    </Typography>
  );
}

/** Props of {@link Chip}. */
export interface ChipProps {
  /** `sm` or `md`; `md` when left out. */
  size?: "sm" | "md";
  /** The tone; `default` when left out. */
  tone?: Exclude<CardTone, "muted">;
  /** The chip's text. */
  children: string;
}

/**
 * A compact, non-interactive label.
 *
 * @param props - the size, tone and text
 * @returns the chip
 */
export function Chip({ size = "md", tone = "default", children }: ChipProps): ReactElement {
  return (
    <HeroChip variant="secondary" color={tone} size={size}>
      <HeroChip.Label>{children}</HeroChip.Label>
    </HeroChip>
  );
}

/** Props of {@link Notice}. */
export interface NoticeProps {
  /** The tone: `accent` for information, `success` for a done line. */
  tone: "accent" | "success";
  /** The message. */
  title: string;
}

/**
 * An inline message with the tone's own icon. Announced politely (`status`), never as an alert.
 *
 * @param props - the tone and message
 * @returns the notice
 */
export function Notice({ tone, title }: NoticeProps): ReactElement {
  return (
    <Alert status={tone} role="status" aria-live="polite">
      <Alert.Indicator />
      <Alert.Content>
        <Alert.Title>{title}</Alert.Title>
      </Alert.Content>
    </Alert>
  );
}

/** Props of {@link Figure}. */
export interface FigureProps {
  /** What the figure is. */
  label: string;
  /** The figure, already written for the reader's language. */
  value: string;
  /** The change against the period before, in words, when there is one. */
  badge?: string | undefined;
}

/**
 * One key figure on its own card: the label, the value and the change as a small chip.
 *
 * @param props - the label, value and change
 * @returns the figure
 */
export function Figure({ label, value, badge }: FigureProps): ReactElement {
  return (
    // A block, not the card's flex column: its one child is a size container, which a flex item lays out again on
    // every measuring pass.
    <Card className="block min-w-0">
      <div className="@container">
        <div className="min-w-0 flex-1">
          <div className="@container flex w-full flex-col gap-1 text-start">
            <Text type="small" tone="muted">
              {label}
            </Text>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xl font-semibold tabular-nums @[8rem]:text-2xl @[10rem]:text-(length:--text-metric) @[10rem]:tracking-(--text-metric--letter-spacing)">
                {value}
              </span>
              {badge ? <Chip size="sm">{badge}</Chip> : null}
            </div>
          </div>
        </div>
      </div>
    </Card>
  );
}

/** Props of {@link FigureBand}. */
export interface FigureBandProps {
  /** The band's name, for assistive technology. */
  label: string;
  /** The figures, one {@link Figure} each. */
  children: ReactElement[];
}

/**
 * A band of figures on one card: two to a row, side by side with dividers once the card is 36rem wide (a container
 * query), with logical borders so it reads the same in Arabic.
 *
 * @param props - the band's name and its figures
 * @returns the band
 */
export function FigureBand({ label, children }: FigureBandProps): ReactElement {
  return (
    <Card role="group" aria-label={label} className="block p-0">
      <div className="@container">
        <div className="grid grid-cols-2 gap-y-4 py-4 @xl:auto-cols-fr @xl:grid-flow-col @xl:grid-cols-none">
          {children.map((child, index) => (
            <div
              key={child.key ?? index}
              className={cn("min-w-0 px-4", index > 0 && "@xl:border-s @xl:border-separator")}
            >
              {child}
            </div>
          ))}
        </div>
      </div>
    </Card>
  );
}
