/**
 * Small parts of the "ai" area: the list of ticks.
 */
import { Check } from "@gravity-ui/icons";

/** Ticks on their pale lime discs (the board's `lr-cmp-list`). */
export function TickList({ items }: { items: readonly string[] }) {
  return (
    <ul className="flex flex-col gap-3.5">
      {items.map((c) => (
        <li key={c} className="flex items-start gap-3 text-[16px] leading-[1.4] font-medium">
          <span
            aria-hidden="true"
            className="flex size-5 flex-none items-center justify-center rounded-full bg-accent-soft text-mark"
          >
            <Check className="size-3.5" />
          </span>
          {c}
        </li>
      ))}
    </ul>
  );
}
