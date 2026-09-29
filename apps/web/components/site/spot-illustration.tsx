import errorDark from "@academorix/brand/assets/illustrations/error-dark.svg";
import errorLight from "@academorix/brand/assets/illustrations/error-light.svg";
import { cn } from "@heroui/styles";
import Image from "next/image";

/**
 * The brand kit's spot illustrations (`@academorix/brand/assets/illustrations`): flat line
 * drawings with one volt block. Both theme variants render and CSS shows the one matching
 * the local scope (`dark:` follows a nested `.dark` stage too). Decorative: the heading
 * next to it carries the meaning, so the images are `alt=""`.
 */
const SPOTS = {
  error: { light: errorLight, dark: errorDark },
} as const;

export function SpotIllustration({
  name,
  className,
}: {
  name: keyof typeof SPOTS;
  className?: string;
}) {
  const spot = SPOTS[name];
  return (
    <span aria-hidden className={cn("block", className)}>
      <Image alt="" className="h-auto w-full dark:hidden" src={spot.light} />
      <Image alt="" className="hidden h-auto w-full dark:block" src={spot.dark} />
    </span>
  );
}
