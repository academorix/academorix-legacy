import { useDismissals } from "@academorix/api/react";
import { Button } from "@heroui/react";

import { Notice } from "@/components/platform/notice";
import { useShellV2 } from "@/components/platform/page-info/shell-v2";
import { useDeferredCatalog, useI18n } from "@/components/i18n/i18n";

import { useOpenPageHelp, useRouteHelp } from "./page-help";
import { howToKey, PAGE_HELP } from "./registry";

const ALL = "tour:all";

/*
 * A dismissible "Get started" card above a page that has help (#56): the page's how-to steps
 * from the help registry, once per person per page. "Hide all tips" turns every card off.
 * State is the person's server-side dismissals, so it follows them across devices. Never blocks.
 * A drawer open over the page (a child route such as `/teams/import`) leaves it in place: the
 * card reads the page under the drawer, so the page keeps its content and position (T16). It
 * goes only when dismissed.
 */
export function GetStartedCard() {
  const v2 = useShellV2();
  const { t } = useI18n();
  const dismissals = useDismissals();
  const open = useOpenPageHelp();
  const page = useRouteHelp();
  const id = page ? `tour:${page}` : "";
  const helpReady = useDeferredCatalog("help", Boolean(page));
  // New shell: tips live in the title's info card (`useGetStartedTips`), never on the page.
  if (
    v2 ||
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
