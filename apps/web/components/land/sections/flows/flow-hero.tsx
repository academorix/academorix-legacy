/**
 * The frame of the site's utility pages in the 2026-11 design (the "flows": `/join/<token>`,
 * `/pay/<token>`, `/s/<token>`, `/auth/magic`, `/documents/sign/<id>`, the 404 and the error
 * page). The hero vocabulary of the marketing pages (`ld-hero`, the soft slab on the lean, the
 * eyebrow and the display title) with the page's task under the title and a brand illustration on
 * the far side. No state and no server-only import: the 404 and error pages are client components.
 */
import type { BrandIllustrationName } from "@academorix/brand/illustrations";
import { cn } from "@heroui/styles";
import type { ReactNode } from "react";

import { BrandIllustration } from "@/components/site/spot-illustration";

import { Bars, Eyebrow, Slab, Title, type TitleSize } from "../../kit/base";

export function FlowHero({
  eyebrow,
  title,
  mark,
  titleId,
  lede,
  size = "h1",
  illustration,
  role,
  className,
  children,
}: {
  eyebrow: string;
  title: string;
  /** The one word of the title on the lime slab. */
  mark?: string;
  /** id of the h1 (the section's `aria-labelledby`). */
  titleId: string;
  lede?: string;
  size?: TitleSize;
  /** The brand drawing on the far side (hidden on phones, where the task comes first). */
  illustration?: BrandIllustrationName;
  /** `alert` on the error page. */
  role?: "alert";
  className?: string;
  /** The page's task: actions, a card, a form. */
  children?: ReactNode;
}) {
  return (
    <section aria-labelledby={titleId} className={cn("ld-hero ld-flow", className)} role={role}>
      {illustration ? <Slab tone="soft" /> : null}
      <div
        className={cn(
          "ld-wrap grid items-center gap-(--ld-col-gap)",
          illustration && "min-[900px]:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]",
        )}
      >
        <div className="flex min-w-0 flex-col items-start gap-6">
          <Eyebrow>{eyebrow}</Eyebrow>
          <Title as="h1" className="ld-flow-t" id={titleId} mark={mark} size={size}>
            {title}
          </Title>
          {lede ? <p className="ld-lead text-muted">{lede}</p> : null}
          {children}
        </div>
        {illustration ? (
          <div className="relative flex min-w-0 justify-center max-[899px]:hidden">
            <Bars className="absolute -top-4 end-0" size="sm" />
            <BrandIllustration className="ld-flow-art" name={illustration} />
          </div>
        ) : null}
      </div>
    </section>
  );
}

/** A small capital label over a group (the store buttons, a code). */
export function FlowLabel({ children, className }: { children: ReactNode; className?: string }) {
  return <p className={cn("ld-label", className)}>{children}</p>;
}
