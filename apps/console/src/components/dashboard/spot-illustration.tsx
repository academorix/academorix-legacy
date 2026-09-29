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
import { clsx } from "clsx";

/**
 * The brand kit's six spot illustrations (`@academorix/brand/assets/illustrations`): flat
 * line drawings with one volt block. Both theme variants are in the page and CSS shows the
 * one for the current theme (`dark:` = inside `.dark`). Decorative — the empty state's
 * title carries the meaning — so the images are `alt=""`.
 *
 *   empty-schedule  nothing scheduled        attendance  registers / attendance
 *   payment         payments, invoices       pennant-win all done, nothing overdue
 *   onboarding      first run, nothing yet   error       error boundary, 404
 */
const SPOTS = {
  "empty-schedule": { light: emptyScheduleLight, dark: emptyScheduleDark },
  attendance: { light: attendanceLight, dark: attendanceDark },
  payment: { light: paymentLight, dark: paymentDark },
  "pennant-win": { light: pennantWinLight, dark: pennantWinDark },
  onboarding: { light: onboardingLight, dark: onboardingDark },
  error: { light: errorLight, dark: errorDark },
} as const;

export type SpotName = keyof typeof SPOTS;

export function SpotIllustration({ name, className }: { name: SpotName; className?: string }) {
  const spot = SPOTS[name];
  return (
    <span aria-hidden className={clsx("block w-full", className)}>
      <img alt="" className="h-auto w-full dark:hidden" height={320} src={spot.light} width={560} />
      <img
        alt=""
        className="hidden h-auto w-full dark:block"
        height={320}
        src={spot.dark}
        width={560}
      />
    </span>
  );
}
