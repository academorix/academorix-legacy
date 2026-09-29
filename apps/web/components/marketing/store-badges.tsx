import { LogoApple, LogoGooglePlay } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";

import type { UiLabels } from "@/lib/marketing/content";

/**
 * App-store buttons, styled in-house (the official badges need the stores' artwork).
 * Links are placeholders until the listings are live.
 */
export function StoreBadges({
  labels,
  className,
}: {
  labels: UiLabels["store"];
  className?: string;
}) {
  const cls =
    "inline-flex h-14 min-w-[180px] items-center gap-3 rounded-[6px] bg-night px-4 text-chalk shadow-[0_0_0_1px_oklch(0.34_0.006_125)] transition-transform duration-(--motion-quick) ease-(--ease-press) hover:bg-graphite active:scale-(--press-scale) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus motion-reduce:transition-none motion-reduce:active:scale-100";
  return (
    <div className={cn("flex flex-wrap gap-3", className)}>
      <a aria-label={labels.appStoreLabel} className={cls} href="#">
        <LogoApple aria-hidden className="size-7" />
        <span className="flex flex-col leading-tight">
          <span className="text-[11px]">{labels.appStoreLine}</span>
          <span className="text-lg font-semibold">{labels.appStore}</span>
        </span>
      </a>
      <a aria-label={labels.playLabel} className={cls} href="#">
        <LogoGooglePlay aria-hidden className="size-6" />
        <span className="flex flex-col leading-tight">
          <span className="text-[11px]">{labels.playLine}</span>
          <span className="text-lg font-semibold">{labels.googlePlay}</span>
        </span>
      </a>
    </div>
  );
}
