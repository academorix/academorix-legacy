import { ACADEMORIX_FONT_BASELINE } from "@academorix/brand/theme-definitions";
import { isBaselineInput } from "@academorix/theming";
import { clsx } from "clsx";
import type { CSSProperties } from "react";

import { Wordmark } from "@academorix/web-ui";
import { useI18n } from "@/components/i18n/i18n";
import { lastAcademyIsBranded, useTheme } from "@/components/theme/theme";

/*
 * "Powered by Academorix" (spec 043, requirement 4): shown while an academy brand is active —
 * the console sidebar footer and the sign-in frame. Drawn in the Academorix wordmark colours
 * on a surface that passes the contrast gate, whatever the academy chose (4.4): the theme's
 * own variables are re-pinned to the baseline inside the mark.
 */
export function PoweredBy({
  className,
  /** Signed out (sign-in frame): use the last academy's stored theme. */
  signedOut = false,
}: {
  className?: string;
  signedOut?: boolean;
}) {
  const { t } = useI18n();
  const { tenantInput, output, resolvedTheme } = useTheme();
  const branded = signedOut ? lastAcademyIsBranded() : !isBaselineInput(tenantInput);
  if (!branded) return null;
  const p = output.poweredBy[resolvedTheme];
  const style = {
    "--mark": p.mark,
    "--foreground": p.foreground,
    "--font-display": ACADEMORIX_FONT_BASELINE.display,
    background: p.background,
    color: p.foreground,
  } as CSSProperties;
  return (
    <p
      className={clsx(
        "flex items-center gap-1.5 rounded-surface px-2 py-1.5 type-caption",
        className,
      )}
      data-testid="powered-by"
      style={style}
    >
      <span>{t("theming.poweredBy")}</span>
      <Wordmark className="h-3.5 type-small" />
    </p>
  );
}
