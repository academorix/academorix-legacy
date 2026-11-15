import { Flask } from "@gravity-ui/icons";

import { ToneChip } from "@/components/kit";
import { Notice } from "@/components/notice";
import { useT } from "@/lib/i18n";

/**
 * The permanent strip of this build: "Beta preview · sample data". It is on every screen, the
 * sign-in, the wall and the public pages included, and cannot be dismissed. A screen never
 * carries two strips: where another strip must show (the public register's "child in danger"
 * line, the first run's set-up strip) the beta notice is `BetaChip` in the header instead.
 */
export function BetaStrip({ large = false }: { large?: boolean }) {
  const t = useT();
  return (
    <Notice strip kind="warning" large={large} role="note" title={t("oversight.beta.strip")} />
  );
}

/** The same notice as a small chip in a header, on a screen whose one strip says something else. */
export function BetaChip() {
  const t = useT();
  return <ToneChip icon={Flask} label={t("oversight.beta.strip")} tone="warning" />;
}
