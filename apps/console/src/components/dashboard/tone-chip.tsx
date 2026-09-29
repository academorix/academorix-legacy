import type { CircleInfo } from "@gravity-ui/icons";
import { Chip } from "@heroui/react";

export type ChipTone = "default" | "accent" | "success" | "warning" | "danger";

/** Soft status chip: icon + word, so state is never carried by colour alone. */
export function ToneChip({
  tone,
  icon: I,
  label,
}: {
  tone: ChipTone;
  icon?: typeof CircleInfo;
  label: string;
}) {
  return (
    <Chip color={tone} size="sm" variant="soft">
      {I ? <I aria-hidden className="size-3" /> : null}
      <Chip.Label className="whitespace-nowrap">{label}</Chip.Label>
    </Chip>
  );
}
