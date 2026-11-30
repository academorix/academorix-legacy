import { Signal } from "@gravity-ui/icons";
import { useSyncExternalStore, type ReactNode } from "react";

import { usePhone } from "@/components/overlay/overlay";

/*
 * The one iPhone frame (apps/academorix/docs/src/internal/standards/ui.md "Frames"): on a wide screen the inspector app is
 * shown as the real 390 x 844 screen inside the device, with the status bar at 9:41 on its own
 * layer, the Dynamic Island and the home indicator; on a phone the app fills the screen and the
 * device's own safe areas apply. The hardware and the status bar never mirror right to left;
 * the screen inside follows the language.
 */

const FRAME_HEIGHT = 844 + 22;
const STAGE_PADDING = 48;

/** How much of its true size the frame can show in the window's height (never above 1). */
function useFrameScale() {
  return useSyncExternalStore(
    (onChange) => {
      window.addEventListener("resize", onChange);
      return () => window.removeEventListener("resize", onChange);
    },
    () =>
      Math.round(
        Math.min(1, Math.max(0.55, (window.innerHeight - STAGE_PADDING) / FRAME_HEIGHT)) * 100,
      ) / 100,
    () => 1,
  );
}

export function PhoneFrame({
  label,
  dir,
  children,
}: {
  /** The frame's accessible name: what is shown inside it. */
  label: string;
  /** The direction of the screen inside (the hardware stays as it is). */
  dir: "ltr" | "rtl";
  children: ReactNode;
}) {
  const phone = usePhone();
  const scale = useFrameScale();
  // Under 900 px the app fills the screen; wider than a phone (a tablet held upright) it is one
  // phone-width column in the middle, never stretched across the window.
  if (phone) return <div className="phone-app phone-app--column">{children}</div>;
  return (
    <div className="phone-stage">
      <div aria-label={label} className="phone-frame" role="group" style={{ zoom: scale }}>
        <div className="phone-frame__screen">
          <div aria-hidden className="phone-frame__status">
            <span>9:41</span>
            <span className="flex items-center gap-1.5">
              <Signal className="size-4" />
              <span className="block h-3 w-6 rounded-mark border border-current p-px">
                <span className="block h-full w-full rounded-mark bg-current" />
              </span>
            </span>
          </div>
          <div aria-hidden className="phone-frame__island" />
          <div className="phone-app" dir={dir}>
            {children}
          </div>
          <div aria-hidden className="phone-frame__home" />
        </div>
      </div>
    </div>
  );
}
