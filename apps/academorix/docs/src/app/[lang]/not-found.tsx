import { DocsPage } from "fumadocs-ui/layouts/notebook/page";

import {
  NotFoundView,
  type NotFoundData,
} from "@/src/components/brand-illustration/not-found-view";
import type { Lang } from "@/src/functions/i18n.function";
import { startLists } from "@/src/functions/start-lists";

/**
 * A missing help page, branded (Help canvas v3 "page not found"): the error drawing in the guide
 * frame, "Error 404", the title and one line, the search, the way back and to support, then the
 * role pages and the Popular list (lib/start-lists.ts, the same lists as the empty search dialog).
 * Next gives a not-found page no params, so every language's lists are prerendered here and the
 * view picks the reader's from the address.
 */
export default function NotFound() {
  // Typed per language, so a new language in lib/i18n.ts fails here until it has its lists.
  const all: Record<Lang, NotFoundData> = {
    en: startLists("en"),
    ar: startLists("ar"),
    ru: startLists("ru"),
  };
  return (
    <DocsPage full tableOfContent={{ enabled: false }}>
      <NotFoundView data={all} />
    </DocsPage>
  );
}
