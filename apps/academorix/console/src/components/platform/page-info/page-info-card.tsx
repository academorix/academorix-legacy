import { CirclePlay, FileText, ArrowRotateLeft } from "@gravity-ui/icons";
import { Button, Popover } from "@heroui/react";
import { Link, useLocation } from "react-router";

import { useOpenPageHelp, useRouteHelp } from "@/components/dashboard/help/page-help";
import { PageTipsBlock, useGetStartedTips } from "@/components/dashboard/help/page-tips";
import { AppBanner, appTipDue } from "@/components/dashboard/apps/get-apps";
import { useT } from "@/components/i18n/i18n";

import { useStories } from "../story-host";
import { hasPageHelp } from "./page-help";
import { usePageHelp } from "./use-page-help";
import { InfoButton } from "../inline-help";

/*
 * The "i" beside the page title (new shell): one card that says what the page is, what you can
 * do here (three actions at most), the guide, the video and the tour. It reads the page's one
 * help record (`usePageHelp`), and a part with nothing behind it is not drawn; with nothing at
 * all the button is gone too. News and tips live here and in What's new, never on the page: the
 * phone-app tip is its row, and the page's "Get started" steps theirs (a dot on the "i" until the
 * person opens the card on that page).
 */
export function PageInfoCard({ title, help: helpId }: { title: string; help?: string }) {
  const t = useT();
  const help = usePageHelp(helpId);
  const openHelp = useOpenPageHelp();
  const stories = useStories();
  const { pathname } = useLocation();
  const tip = appTipDue();
  const tips = useGetStartedTips(useRouteHelp());
  if (!hasPageHelp(help) && !tip && !tips) return null;
  const story = help.tour ? (stories?.storyFor(pathname) ?? null) : null;
  return (
    <Popover onOpenChange={(open) => open && tips?.markSeen()}>
      <InfoButton
        cue={tips?.fresh}
        cueLabel={tips?.title}
        label={title}
        testId="page-info-button"
      />
      <Popover.Content className="w-80 max-w-[calc(100vw-2rem)] p-0" placement="bottom start">
        <Popover.Dialog aria-label={title} className="space-y-3 p-3 outline-none">
          <Popover.Heading className="type-h3 leading-tight">{title}</Popover.Heading>
          {help.summary ? <p className="type-small text-muted">{help.summary}</p> : null}
          {help.actions.length > 0 ? (
            <div className="space-y-1">
              <p className="type-small font-semibold">{t("pageInfo.actions")}</p>
              <ul className="flex flex-col">
                {help.actions.map((a) => (
                  <li key={a.href}>
                    <Link
                      className="type-small inline-flex min-h-8 items-center text-link underline-offset-4 hover:underline"
                      to={a.href}
                    >
                      {a.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {help.guide || (help.helpId && openHelp) || help.video || story ? (
            <div className="flex flex-wrap gap-2">
              {help.helpId && openHelp ? (
                <Button
                  size="sm"
                  variant="secondary"
                  onPress={() => openHelp({ page: help.helpId! })}
                >
                  <FileText aria-hidden className="size-4" />
                  {t("pageInfo.guide")}
                </Button>
              ) : help.guide ? (
                <Link className="button button--secondary button--sm" to={help.guide}>
                  <FileText aria-hidden className="size-4" />
                  {t("pageInfo.guide")}
                </Link>
              ) : null}
              {help.video ? (
                <a
                  className="button button--secondary button--sm"
                  href={help.video}
                  rel="noopener noreferrer"
                  target="_blank"
                >
                  <CirclePlay aria-hidden className="size-4" />
                  {t("pageInfo.video")}
                </a>
              ) : null}
              {story ? (
                <Button
                  size="sm"
                  variant="secondary"
                  onPress={() => stories?.open(story, "info_button")}
                >
                  <ArrowRotateLeft aria-hidden className="size-4 rtl:-scale-x-100" />
                  {t("pageInfo.tour")}
                </Button>
              ) : null}
            </div>
          ) : null}
          {tips ? <PageTipsBlock tips={tips} /> : null}
          {tip ? <AppBanner inCard /> : null}
        </Popover.Dialog>
      </Popover.Content>
    </Popover>
  );
}
