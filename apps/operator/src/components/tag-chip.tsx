import { Chip } from "@heroui/react";
import type { ReactNode } from "react";

/**
 * A read-only tag (a kind, a type, a change word): the library's small soft Chip, not a hand-made
 * grey span. It names a thing and does nothing when pressed; status goes through `ToneChip`.
 */
export function TagChip({
  children,
  dir,
  className,
}: {
  children: ReactNode;
  dir?: "auto" | "ltr" | "rtl";
  className?: string;
}) {
  return (
    <Chip className={className} size="sm" variant="soft">
      <Chip.Label dir={dir}>{children}</Chip.Label>
    </Chip>
  );
}
