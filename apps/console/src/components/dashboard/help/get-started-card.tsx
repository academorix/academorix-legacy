import { useDismissals } from "@academorix/api/react";
import { Button, Card } from "@heroui/react";
import { Xmark } from "@gravity-ui/icons";
import { useLocation } from "react-router";

import { useI18n } from "@/lib/i18n";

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
  if (!page || !dismissals.ready || dismissals.isDismissed(id) || dismissals.isDismissed(ALL))
    return null;
  const steps = PAGE_HELP[page]!.howTo.slice(0, 3);
  return (
    <Card className="mb-4" data-testid="get-started-card">
      <Card.Header className="flex-row items-start justify-between gap-2">
        <Card.Title>{t("tours.getStarted.title")}</Card.Title>
        <Button
          isIconOnly
          aria-label={t("tours.getStarted.dismiss")}
          size="sm"
          variant="ghost"
          onPress={() => void dismissals.dismiss(id)}
        >
          <Xmark />
        </Button>
      </Card.Header>
      <Card.Content>
        <ol className="list-decimal space-y-1 ps-5 text-muted">
          {steps.map((s) => (
            <li key={s}>{t(howToKey(page, s) as never)}</li>
          ))}
        </ol>
      </Card.Content>
      <Card.Footer className="gap-2">
        {open ? (
          <Button size="sm" variant="secondary" onPress={() => open({ page, tab: "howTo" })}>
            {t("tours.getStarted.learnMore")}
          </Button>
        ) : null}
        <Button size="sm" variant="ghost" onPress={() => void dismissals.dismiss(ALL)}>
          {t("tours.getStarted.hideAll")}
        </Button>
      </Card.Footer>
    </Card>
  );
}
