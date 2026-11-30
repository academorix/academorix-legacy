import { Flask } from "@gravity-ui/icons";

import { StatusChip } from "@/components/kit-console/status-chip";
import { Notice } from "@/components/notice/notice";
import { useT } from "@/components/i18n/i18n";
import { isDemo } from "@/functions/mode.function";

/*
 * The strip that says this is not live data. Two sources, one rule:
 *
 *   - the demo build (`VITE_OVERSIGHT_MODE=demo`) says "Beta preview · sample data" on every screen, as a
 *     constant of the build: the sign-in, the wall and the public pages included;
 *   - any build says "Preview environment" where the server names a preview environment: the page passes the
 *     `environment` its own answer carried (the session's, the sign-in context's, the register's), and only
 *     `beta` shows. A production server never answers `beta`, so a production build shows no strip.
 *
 * A screen never carries two strips: where another strip must show (the public register's "child in danger"
 * line, the first run's set-up strip) the notice is `EnvironmentChip` in the header instead. The strip cannot
 * be dismissed.
 */

type Environment = "beta" | "staging" | "production";

const shown = (environment: Environment | undefined) => isDemo || environment === "beta";

function words(t: ReturnType<typeof useT>): string {
  // The two keys sit in the branches of the build flag: a production build keeps only its own.
  return isDemo ? t("oversight.demo.strip") : t("oversight.environment.preview.strip");
}

export function EnvironmentStrip({
  environment,
  large = false,
}: {
  /** What the page's own answer said the environment is; absent on a page that has no answer yet (demo build only). */
  environment?: Environment;
  large?: boolean;
}) {
  const t = useT();
  if (!shown(environment)) return null;
  return <Notice strip kind="warning" large={large} role="note" title={words(t)} />;
}

/** The same notice as a small chip in a header, on a screen whose one strip says something else. */
export function EnvironmentChip({ environment }: { environment?: Environment }) {
  const t = useT();
  if (!shown(environment)) return null;
  return <StatusChip icon={Flask} label={words(t)} tone="warning" />;
}
