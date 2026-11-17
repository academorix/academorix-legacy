import { useI18n } from "@/lib/i18n";

import { ScreenPlaceholder } from "./ui";

/*
 * Website > words: a stub the shell registered. Replace the body, keep the export name
 * (`app.tsx` loads it lazily). Shared pieces: `./ui`; words: `@/lib/website/i18n` (header comment).
 Belongs to the academy-sites lane (board OpsWordCatalogue): only the route, the nav item and this stub are the shell's.
 */
export function WebsiteWordsScreen() {
  const { t } = useI18n();
  return <ScreenPlaceholder title={t("ops.nav.websiteWords")} />;
}
