import { Notice } from "@/components/notice";
import { useT } from "@/lib/i18n";

/**
 * The permanent strip of this build: "Beta preview · sample data". It is on every screen, the
 * sign-in, the wall and the public pages included, and cannot be dismissed.
 */
export function BetaStrip({ large = false }: { large?: boolean }) {
  const t = useT();
  return (
    <Notice strip kind="warning" large={large} role="note" title={t("oversight.beta.strip")} />
  );
}
