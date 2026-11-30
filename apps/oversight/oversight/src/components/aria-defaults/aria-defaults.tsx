import { useEffect } from "react";

import { useI18n, type AppKey } from "@/components/i18n/i18n";

/*
 * HeroUI writes a few accessible names itself, in English, and offers no prop to change them: the
 * scroll buttons of a tab bar ("Scroll tabs left") and the clear button of a search field
 * ("Close"), and the remove button of a filter tag ("Remove tag"). This is the one place that gives them the page's language, so a screen reader in
 * Arabic never hears English. It keeps the English original in `data-aria-default`, so a switch
 * back to English restores it. Everything else (drawers, sheets, drop zones) is named by the
 * screen or by React Aria's own locale (`OversightI18n`).
 */

const SCROLL_TABS: Record<string, AppKey> = {
  "Scroll tabs down": "oversight.aria.scrollTabs.down",
  "Scroll tabs left": "oversight.aria.scrollTabs.left",
  "Scroll tabs right": "oversight.aria.scrollTabs.right",
  "Scroll tabs up": "oversight.aria.scrollTabs.up",
};
const DEFAULT = "data-aria-default";

export function LocalizedAriaDefaults() {
  const { t } = useI18n();

  useEffect(() => {
    const rename = (el: Element, key: AppKey | undefined, values?: { name: string }) => {
      if (!key) return;
      el.setAttribute(DEFAULT, el.getAttribute(DEFAULT) ?? el.getAttribute("aria-label") ?? "");
      const label = t(key, values);
      if (el.getAttribute("aria-label") !== label) el.setAttribute("aria-label", label);
    };
    const apply = (root: ParentNode) => {
      for (const el of root.querySelectorAll(
        '[aria-label^="Scroll tabs "], [data-aria-default^="Scroll tabs "], [data-slot$="clear-button"], [data-slot="tag-remove-button"]',
      )) {
        const original = el.getAttribute(DEFAULT) ?? el.getAttribute("aria-label") ?? "";
        if (original in SCROLL_TABS) rename(el, SCROLL_TABS[original]);
        else if (el.getAttribute("data-slot")?.endsWith("clear-button") && original === "Close")
          rename(el, "oversight.aria.clear");
        else if (el.getAttribute("data-slot") === "tag-remove-button" && original === "Remove tag")
          // The tag's own words name what is removed.
          rename(el, "oversight.aria.removeTag", {
            name: el.closest("[role='row'], [data-slot='tag']")?.textContent?.trim() ?? "",
          });
      }
    };
    apply(document.body);
    const watch = new MutationObserver(() => apply(document.body));
    watch.observe(document.body, { childList: true, subtree: true });
    return () => watch.disconnect();
  }, [t]);

  return null;
}
