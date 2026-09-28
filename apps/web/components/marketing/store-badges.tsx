import { LogoApple, LogoGooglePlay } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";

/**
 * App-store buttons, styled in-house (the official badges need the stores' artwork).
 * Links are placeholders until the listings are live.
 */
export function StoreBadges({ className }: { className?: string }) {
  const cls =
    "inline-flex h-14 min-w-[180px] items-center gap-3 rounded-[6px] bg-night px-4 text-chalk shadow-[0_0_0_1px_oklch(0.34_0.006_125)] transition-transform duration-(--motion-quick) ease-(--ease-press) hover:bg-graphite active:scale-(--press-scale) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus motion-reduce:transition-none motion-reduce:active:scale-100";
  return (
    <div className={cn("flex flex-wrap gap-3", className)}>
      <a aria-label="Download on the App Store (coming soon)" className={cls} href="#">
        <LogoApple aria-hidden className="size-7" />
        <span className="flex flex-col leading-tight">
          <span className="text-[11px]">Download on the</span>
          <span className="text-lg font-semibold">App Store</span>
        </span>
      </a>
      <a aria-label="Get it on Google Play (coming soon)" className={cls} href="#">
        <LogoGooglePlay aria-hidden className="size-6" />
        <span className="flex flex-col leading-tight">
          <span className="text-[11px]">Get it on</span>
          <span className="text-lg font-semibold">Google Play</span>
        </span>
      </a>
    </div>
  );
}
