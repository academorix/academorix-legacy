import { useDismissals } from "@academorix/api/react";
import { Button } from "@heroui/react";
import { useLocation } from "react-router";

import { Notice } from "@/components/platform/notice";
import { useDeferredCatalog, useI18n } from "@/lib/i18n";

import { useOpenPageHelp } from "./page-help";
import { helpIdForPath, howToKey, PAGE_HELP } from "./registry";

const ALL = "tour:all";

/*
 * A dismissible "Get started" card above a page that has help (#56): the page's how-to steps
 * from the help registry, once per person per page. "Hide all tips" turns every card off.
 * State is the person's server-side dismissals, so it follows them across devices. Never blocks.
 */
export function GetStartedCard() {
  const { t } = useI18n();
  const { pathname } = useLocation();
  const dismissals = useDismissals();
  const open = useOpenPageHelp();
  const page = helpIdForPath(pathname);
  const id = page ? `tour:${page}` : "";
  const helpReady = useDeferredCatalog("help", Boolean(page));
  if (
    !page ||
    !helpReady ||
    !dismissals.ready ||
    dismissals.isDismissed(id) ||
    dismissals.isDismissed(ALL)
  )
    return null;
  const steps = PAGE_HELP[page]!.howTo.slice(0, 3);
  return (
    <Notice
      actions={
        <>
          {open ? (
            <Button size="sm" variant="secondary" onPress={() => open({ page, tab: "howTo" })}>
              {t("tours.getStarted.learnMore")}
            </Button>
          ) : null}
          <Button size="sm" variant="ghost" onPress={() => void dismissals.dismiss(ALL)}>
            {t("tours.getStarted.hideAll")}
          </Button>
        </>
      }
      className="mb-4"
      data-testid="get-started-card"
      dismissLabel={t("tours.getStarted.dismiss")}
      kind="tip"
      title={t("tours.getStarted.title")}
      onDismiss={() => void dismissals.dismiss(id)}
    >
      <ol className="mt-1 list-decimal space-y-1 ps-5">
        {steps.map((s) => (
          <li key={s}>{t(howToKey(page, s) as never)}</li>
        ))}
      </ol>
    </Notice>
  );
}
