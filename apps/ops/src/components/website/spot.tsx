import {
  illustrationColours,
  illustrationSvg,
  type BrandIllustrationName,
} from "@academorix/brand/illustrations";

import { useI18n } from "@/components/i18n/i18n";

/*
 * A brand illustration for an empty, error or no-permission state (boards: the picture above the
 * title; ui.md "Illustrations"). The set's own markup, drawn as an image in the colours of each
 * theme (the light one hides in dark, the dark one in light) and mirrored in Arabic. Decorative.
 */
const uri = (name: BrandIllustrationName, theme: "light" | "dark", mirrored: boolean) =>
  `data:image/svg+xml;utf8,${encodeURIComponent(
    illustrationSvg(name, { colours: illustrationColours(theme), mirrored }),
  )}`;

export function Spot({ name, className }: { name: BrandIllustrationName; className?: string }) {
  const { locale } = useI18n();
  const mirrored = locale === "ar";
  const size = `h-auto w-28 ${className ?? ""}`;
  return (
    <>
      <img
        alt=""
        aria-hidden
        className={`${size} dark:hidden`}
        src={uri(name, "light", mirrored)}
      />
      <img
        alt=""
        aria-hidden
        className={`${size} hidden dark:block`}
        src={uri(name, "dark", mirrored)}
      />
    </>
  );
}
