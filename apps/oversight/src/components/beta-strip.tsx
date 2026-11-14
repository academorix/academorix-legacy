import { Flask } from "@gravity-ui/icons";

import { useT } from "@/lib/i18n";

/**
 * The permanent strip of this build: "Beta preview · sample data". It is on every screen, the
 * sign-in, the wall and the public pages included, and cannot be dismissed.
 */
export function BetaStrip() {
  const t = useT();
  return (
    <div
      className="flex min-h-7 shrink-0 items-center justify-center gap-2 bg-warning-soft px-3 py-1 text-center text-xs font-semibold text-warning-soft-foreground"
      role="note"
    >
      <Flask aria-hidden className="size-3.5 shrink-0" />
      {t("oversight.beta.strip")}
    </div>
  );
}
