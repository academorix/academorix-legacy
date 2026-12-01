import { useTenantContext } from "@academorix/api/react";
import { ACADEMORIX_FONT_BASELINE } from "@academorix/brand/theme-definitions";
import { isBaselineInput } from "@academorix/theming";
import { useTenant } from "@academorix/tenancy";
import { motion, useReducedMotion } from "motion/react";
import { useEffect, useState, type CSSProperties } from "react";

import { BrandLogo } from "@/components/appearance/brand-logo";
import { Wordmark } from "@academorix/web-ui";
import { WorkspaceLogo } from "@/components/dashboard/workspace/workspace-picker";
import { useI18n } from "@/components/i18n/i18n";
import {
  browserStorage,
  markHandoverSeen,
  shouldPlayHandover,
} from "@/functions/logo-handover.function";
import { useTheme } from "@/components/theme/theme";

/*
 * LogoHandover (M13, apps/academorix/help/src/internal/standards/ui.md "Logo handover"): when a person first enters an
 * academy's workspace on this device, the Academorix mark hands over to the academy's crest —
 * the crest leads, the academy name sits under it, "by Academorix" is the small lockup below.
 * About 1.6 s, once per academy per device, transform and opacity only. Decorative and
 * aria-hidden; it never takes focus, a click / tap / Escape skips it, and it removes itself.
 * The console underneath is already mounted and loading. Reduced motion: no scale or movement,
 * a plain 0.8 s opacity fade of the final lockup.
 */

const TOTAL = 1.6;
const REDUCED_TOTAL = 0.8;
const EASE = [0.22, 1, 0.36, 1] as const;

export function LogoHandover() {
  const { tenant } = useTenant();
  const ctx = useTenantContext();
  const academy = tenant ?? ctx.data?.tenant ?? null;
  const { tenantInput, output, resolvedTheme } = useTheme();
  const reduce = useReducedMotion();
  const { t } = useI18n();
  const [playing, setPlaying] = useState(false);
  const tenantId = academy?.id ?? null;
  const themeLoaded = tenantInput !== null;
  const branded = !isBaselineInput(tenantInput);

  useEffect(() => {
    const storage = browserStorage();
    if (!tenantId || !shouldPlayHandover({ tenantId, themeLoaded, branded, storage })) return;
    // Written before the first frame: a strict-mode double mount or a remount never replays.
    markHandoverSeen(tenantId, storage);
    // oxlint-disable-next-line react/set-state-in-effect -- it plays only after the "seen" mark is in storage, a side effect render must not do
    setPlaying(true);
  }, [tenantId, themeLoaded, branded]);

  useEffect(() => {
    if (!playing) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setPlaying(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [playing]);

  if (!playing || !academy) return null;

  // The product mark never takes the academy's brand: pin the baseline colours (as PoweredBy).
  const p = output.poweredBy[resolvedTheme];
  const pinned = {
    "--mark": p.mark,
    "--foreground": p.foreground,
    "--font-display": ACADEMORIX_FONT_BASELINE.display,
    background: p.background,
    color: p.foreground,
  } as CSSProperties;

  const total = reduce ? REDUCED_TOTAL : TOTAL;
  const step = (from: number, to: number) => ({
    duration: (to - from) * total,
    delay: from * total,
    ease: EASE,
  });

  return (
    <motion.div
      animate={{ opacity: reduce ? [0, 1, 1, 0] : [1, 1, 0] }}
      aria-hidden
      className="fixed inset-0 z-[100] grid cursor-default place-items-center bg-background"
      data-testid="logo-handover"
      initial={{ opacity: reduce ? 0 : 1 }}
      transition={{
        duration: total,
        ease: "easeOut",
        times: reduce ? [0, 0.3, 0.7, 1] : [0, 0.75, 1],
      }}
      onAnimationComplete={() => setPlaying(false)}
      onClick={() => setPlaying(false)}
    >
      <div className="relative flex flex-col items-center gap-3 text-center">
        {reduce ? null : (
          // The Academorix mark, centred first, then scaling down into the lockup below.
          <motion.div
            animate={{ opacity: [0, 1, 1, 0], scale: [0.9, 1, 1, 0.3] }}
            className="absolute inset-0 grid place-items-center"
            initial={{ opacity: 0, scale: 0.9 }}
            transition={{ duration: 0.6 * total, ease: EASE, times: [0, 0.3, 0.7, 1] }}
          >
            <Wordmark className="h-16" markOnly />
          </motion.div>
        )}
        <motion.div
          animate={{ opacity: 1, scale: 1 }}
          className="flex flex-col items-center gap-3"
          initial={reduce ? { opacity: 1 } : { opacity: 0, scale: 0.85 }}
          transition={reduce ? { duration: 0 } : step(0.35, 0.65)}
        >
          <BrandLogo fallback={<WorkspaceLogo size={96} workspace={academy} />} size={96} />
          <span className="bidi-name max-w-[80vw] truncate type-title" dir="auto">
            {academy.name}
          </span>
        </motion.div>
        <motion.p
          animate={{ opacity: 1 }}
          className="flex items-center gap-1.5 rounded-surface px-2 py-1.5 type-caption"
          initial={{ opacity: reduce ? 1 : 0 }}
          style={pinned}
          transition={reduce ? { duration: 0 } : step(0.5, 0.7)}
        >
          <span>{t("theming.handover.by")}</span>
          <Wordmark className="h-3.5 type-small" />
        </motion.p>
      </div>
    </motion.div>
  );
}

/**
 * The small "by Academorix" lockup, drawn in the pinned Academorix colours (as `PoweredBy`, never the
 * academy's brand). The finish pages lead with the academy and close the lead with it.
 */
export function ByAcademorix() {
  const { output, resolvedTheme } = useTheme();
  const { t } = useI18n();
  const p = output.poweredBy[resolvedTheme];
  const pinned = {
    "--mark": p.mark,
    "--foreground": p.foreground,
    "--font-display": ACADEMORIX_FONT_BASELINE.display,
    background: p.background,
    color: p.foreground,
  } as CSSProperties;
  return (
    <p
      className="flex items-center gap-1.5 rounded-surface px-2 py-1.5 type-caption"
      style={pinned}
    >
      <span>{t("theming.handover.by")}</span>
      <Wordmark className="h-3.5 type-small" />
    </p>
  );
}
