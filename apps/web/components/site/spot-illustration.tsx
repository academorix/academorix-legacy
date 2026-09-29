import attendanceDark from "@academorix/brand/assets/illustrations/attendance-dark.svg";
import attendanceLight from "@academorix/brand/assets/illustrations/attendance-light.svg";
import emptyScheduleDark from "@academorix/brand/assets/illustrations/empty-schedule-dark.svg";
import emptyScheduleLight from "@academorix/brand/assets/illustrations/empty-schedule-light.svg";
import errorDark from "@academorix/brand/assets/illustrations/error-dark.svg";
import errorLight from "@academorix/brand/assets/illustrations/error-light.svg";
import onboardingDark from "@academorix/brand/assets/illustrations/onboarding-dark.svg";
import onboardingLight from "@academorix/brand/assets/illustrations/onboarding-light.svg";
import paymentDark from "@academorix/brand/assets/illustrations/payment-dark.svg";
import paymentLight from "@academorix/brand/assets/illustrations/payment-light.svg";
import pennantWinDark from "@academorix/brand/assets/illustrations/pennant-win-dark.svg";
import pennantWinLight from "@academorix/brand/assets/illustrations/pennant-win-light.svg";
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
  onboarding: { light: onboardingLight, dark: onboardingDark },
  attendance: { light: attendanceLight, dark: attendanceDark },
  payment: { light: paymentLight, dark: paymentDark },
  pennantWin: { light: pennantWinLight, dark: pennantWinDark },
  emptySchedule: { light: emptyScheduleLight, dark: emptyScheduleDark },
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
