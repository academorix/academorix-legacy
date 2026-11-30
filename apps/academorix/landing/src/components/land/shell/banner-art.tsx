import { cn } from "@heroui/styles";

import type { Locale } from "@/src/functions/i18n/locale.function";
import type { NavBanner } from "@/src/constants/marketing/content";

import { AiMark } from "../brand/ai-mark";
import { Photo } from "../kit/photo";

/**
 * The picture of a menu banner, drawn from tokens (no artwork of its own): the AI mark's speed
 * bars on night, a library photo, or the data-residency sketch (one lime point where personal
 * data is stored, two quiet points where AI is processed). Decorative: the words beside it carry
 * the meaning.
 */
export function BannerArt({
  banner,
  locale,
  className,
}: {
  banner: Pick<NavBanner, "visual" | "photo">;
  locale: Locale;
  className?: string;
}) {
  const frame = cn(
    "relative h-[104px] overflow-hidden rounded-(--radius-lg) bg-surface-secondary",
    className,
  );
  if (banner.visual === "photo") {
    return (
      <div aria-hidden="true" className={frame}>
        <Photo fill alt="" id={banner.photo} locale={locale} sizes="280px" />
      </div>
    );
  }
  if (banner.visual === "assistant") {
    return (
      <div
        aria-hidden="true"
        className={cn(frame, "dark flex items-center gap-4 bg-background px-5")}
      >
        <AiMark className="size-12 text-(--ai-ink)" />
        <span className="flex flex-1 flex-col gap-2">
          <i className="block h-2 w-[86%] rounded-[2px] bg-surface-tertiary" />
          <i className="block h-2 w-[58%] rounded-[2px] bg-(--ai-ink) opacity-80" />
          <i className="block h-2 w-[72%] rounded-[2px] bg-surface-tertiary" />
        </span>
      </div>
    );
  }
  return (
    <div aria-hidden="true" className={frame}>
      <span className="absolute inset-x-5 top-1/2 border-t border-dashed border-field-border" />
      <span className="absolute start-5 top-1/2 size-3 -translate-y-1/2 rounded-full bg-surface-tertiary shadow-[0_0_0_1px_var(--field-border)]" />
      <span className="absolute start-[38%] top-1/2 size-3 -translate-y-1/2 rounded-full bg-surface-tertiary shadow-[0_0_0_1px_var(--field-border)]" />
      <span className="absolute end-6 top-1/2 grid size-9 -translate-y-1/2 place-items-center rounded-full bg-accent-soft">
        <span className="size-4 rounded-[3px] bg-accent shadow-[0_0_0_1.5px_var(--keyline)]" />
      </span>
    </div>
  );
}
