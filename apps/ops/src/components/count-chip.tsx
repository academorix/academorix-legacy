import { Chip } from "@heroui/react";

/**
 * A number beside a label (the count in a tab, a group heading, a nav row): the library's small soft
 * Chip, so it is one pill in both themes and not a hand-made span. The digits are tabular so a
 * changing count does not shift its neighbours.
 */
export function CountChip({
  n,
  className,
  "aria-hidden": ariaHidden,
}: {
  n: number | string;
  className?: string;
  "aria-hidden"?: boolean;
}) {
  return (
    <Chip aria-hidden={ariaHidden} className={className} size="sm" variant="soft">
      <Chip.Label className="tabular-nums">{n}</Chip.Label>
    </Chip>
  );
}
