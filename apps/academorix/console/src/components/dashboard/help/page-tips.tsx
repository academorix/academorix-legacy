import { useDismissals } from "@academorix/api/react";
import { Button } from "@heroui/react";

import { useDeferredCatalog, useI18n } from "@/components/i18n/i18n";

import { howToKey, PAGE_HELP, type PageHelpId } from "./registry";

/** Shared with the old on-page card and the coach marks. */
const ALL = "tour:all";

/** A page's "Get started" tips as the title's info card shows them (ui.md "Notices"). */
export interface PageTips {
  /** The help page they belong to (the route's). */
  page: string;
  title: string;
  /** The first three how-to steps, translated. */
  steps: readonly string[];
  /** Not opened yet on this page: the "i" carries a dot and adds "Get started" to its name. */
  fresh: boolean;
  /** Opening the card counts as seen, on every device. */
  markSeen: () => void;
  /** Every page's tips and the coach marks. */
  hideAll: () => void;
}

/**
 * The tips for the info card beside the page title (new shell): the same steps and dismissals as
 * the old on-page card, so "Hide all tips" and a page's "seen" follow the person across devices.
 */
export function useGetStartedTips(page: PageHelpId | undefined): PageTips | null {
  const { t } = useI18n();
  const dismissals = useDismissals();
  const helpReady = useDeferredCatalog("help", Boolean(page));
  if (!page || !helpReady || !dismissals.ready || dismissals.isDismissed(ALL)) return null;
  const id = `tour:${page}`;
  const fresh = !dismissals.isDismissed(id);
  return {
    page,
    title: t("tours.getStarted.title"),
    steps: PAGE_HELP[page]!.howTo.slice(0, 3).map((s) => t(howToKey(page, s) as never)),
    fresh,
    markSeen: () => {
      if (fresh) void dismissals.dismiss(id);
    },
    hideAll: () => void dismissals.dismiss(ALL),
  };
}

/** The tips inside an info card: "Get started", the steps, then "Hide all tips". */
export function PageTipsBlock({ tips }: { tips: PageTips }) {
  const { t } = useI18n();
  return (
    <div className="space-y-1" data-testid="page-tips">
      <p className="type-small font-semibold">{tips.title}</p>
      <ol className="type-small list-decimal space-y-1 ps-5 text-muted">
        {tips.steps.map((s) => (
          <li key={s}>{s}</li>
        ))}
      </ol>
      <Button className="-ms-2" size="sm" variant="ghost" onPress={tips.hideAll}>
        {t("tours.getStarted.hideAll")}
      </Button>
    </div>
  );
}
