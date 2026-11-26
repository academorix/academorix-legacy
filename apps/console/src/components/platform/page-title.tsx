import { clsx } from "clsx";
import type { ReactNode } from "react";

import { PageInfoCard } from "./page-info/page-info-card";
import { SetupChip } from "./page-info/setup-chip";
import { useShellV2 } from "./page-info/shell-v2";
import { StoryInfoButton } from "./story-info-button";

/*
 * The one title row (spec 051 D12): every page header — document pages (`PageHeader`) and list
 * pages (`ResourcePageHeader`) — renders its title, meta, description and actions through
 * this, so typography and spacing can't drift between page types.
 */
export function PageTitle({
  title,
  meta,
  description,
  actions,
  className,
  storyButton = true,
}: {
  title: string;
  /** Beside the title: a count, a module chip. */
  meta?: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  className?: string;
  /** The info / replay icon (spec 053); a page whose title isn't its section's can opt out. */
  storyButton?: boolean;
}) {
  // New shell: the "i" opens the info card (what the page is, what you can do, guide, video,
  // tour) and the one Setup chip sits beside it. Old shell: the story replay icon, as before.
  const v2 = useShellV2();
  return (
    <div
      className={clsx("flex flex-wrap items-end justify-between gap-x-4 gap-y-3", className)}
      data-slot="page-title"
    >
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="type-title text-[26px] leading-none italic sm:text-[28px]">{title}</h1>
          {meta}
          {storyButton ? (
            v2 ? (
              <PageInfoCard title={title} />
            ) : (
              <StoryInfoButton title={title} />
            )
          ) : null}
          {v2 ? <SetupChip /> : null}
        </div>
        {description ? (
          <p className="type-small mt-2 max-w-prose text-muted">{description}</p>
        ) : null}
      </div>
      {actions ? (
        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">{actions}</div>
      ) : null}
    </div>
  );
}
