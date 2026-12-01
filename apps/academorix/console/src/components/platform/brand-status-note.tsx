import {
  adjustStatusColours,
  colourFamily,
  parseColor,
  toHex,
  type StatusShift,
} from "@academorix/theming";
import { Alert } from "@heroui/react";
import { useMemo } from "react";

import { Mark } from "./mark";
import { useT } from "@/components/i18n/i18n";

/*
 * Tells an academy, as information and never as an error, that a status colour moved away from
 * its brand colour (apps/academorix/help/src/internal/standards/ui.md, "Brand colour and status colours"). Composes the HeroUI
 * `Alert`; the swatches are decoration, the sentence carries the meaning. Renders nothing when no
 * status colour collides. Info has no token today, so it never appears here.
 */
export function BrandStatusNote({
  colours,
}: {
  colours: ReadonlyArray<string | null | undefined>;
}) {
  const t = useT();
  const key = colours.join("|");
  const shifts = useMemo(() => {
    const parsed = colours.flatMap((c) => {
      const p = c ? parseColor(c) : null;
      return p ? [p] : [];
    });
    return adjustStatusColours(parsed).shifts.filter(
      (s): s is StatusShift & { status: "warning" | "danger" | "success" } => s.status !== "info",
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` is the colours' identity
  }, [key]);
  if (!shifts.length) return null;
  return (
    <div className="space-y-2" data-testid="brand-status-note">
      {shifts.map((s) => {
        const brand = parseColor(s.brand)!;
        return (
          <Alert key={s.status} status="accent">
            <Alert.Indicator />
            <Alert.Content>
              <Alert.Description>
                {t(`theming.statusNote.${s.status}`, {
                  brand: t(`theming.colour.${colourFamily(brand.h)}`),
                  moved: t(`theming.colour.${colourFamily(s.hue)}`),
                })}
              </Alert.Description>
              <div className="mt-2 flex items-center gap-3">
                <Swatch hex={toHex({ ...brand, alpha: 1 })} label={t("theming.statusNote.brand")} />
                <Swatch hex={s.to.light} label={t(`theming.statusNote.swatch.${s.status}`)} />
              </div>
            </Alert.Content>
          </Alert>
        );
      })}
    </div>
  );
}

function Swatch({ hex, label }: { hex: string; label: string }) {
  return (
    <span className="type-caption inline-flex items-center gap-1.5 text-muted">
      <Mark className="size-4 border border-separator" style={{ backgroundColor: hex }} />
      {label}
    </span>
  );
}
