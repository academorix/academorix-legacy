import { cn } from "@heroui/styles";

/**
 * The speed bar — a volt parallelogram at the brand's 12° lean. It stands on the
 * reading-start side of a headline, never through, over or under text. On paper a volt
 * fill carries the 1.5px graphite keyline so its edge clears 3:1; on night the keyline
 * token is volt itself. Decorative: hidden from assistive tech.
 */
export function SpeedBar({ className }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-block shrink-0 bg-volt shadow-[0_0_0_1.5px_var(--keyline)] [transform:skewX(var(--lean))] rtl:[transform:skewX(calc(var(--lean)*-1))]",
        className,
      )}
    />
  );
}
