import {
  illustrationSvg,
  illustrationVar,
  type BrandIllustrationName,
  type IllustrationToken,
} from "@academorix/brand/illustrations";
import { useMemo } from "react";

import { useI18n } from "@/components/i18n/i18n";

/*
 * A brand illustration (`@academorix/brand/illustrations`; apps/academorix/docs/src/internal/standards/ui.md, "Illustrations"),
 * drawn by the brand package's own renderer (`illustrationSvg`): this file draws nothing itself.
 * The colours are the `--illustration-*` variables of the theme it sits in (`illustrations.css`,
 * imported by `styles.css`), so light and dark follow the page, and the drawing mirrors in
 * right-to-left. Decorative: the title next to it carries the meaning.
 */
const TONES: readonly IllustrationToken[] = [
  "panel",
  "primary",
  "shade-1",
  "shade-2",
  "backdrop",
  "cutout",
];
const COLOURS = Object.fromEntries(TONES.map((t) => [t, illustrationVar(t)])) as Record<
  IllustrationToken,
  string
>;

export function SpotIllustration({
  name,
  className = "",
}: {
  name: BrandIllustrationName;
  className?: string;
}) {
  const { dir } = useI18n();
  const markup = useMemo(
    () => illustrationSvg(name, { colours: COLOURS, mirrored: dir === "rtl" }),
    [name, dir],
  );
  return (
    <span
      aria-hidden
      className={`block [&>*]:h-auto [&>*]:w-full ${className}`}
      // The markup is the brand renderer's output for a fixed name, never user input.
      dangerouslySetInnerHTML={{ __html: markup }}
    />
  );
}
