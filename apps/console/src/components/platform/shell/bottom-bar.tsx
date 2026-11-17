import { avatarRoleFor, fullName } from "@academorix/domain";
import { ChevronRight, CircleQuestion, Ellipsis, Magnifier, Pulse } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { clsx } from "clsx";
import { useCallback, useMemo, useState, type JSX, type ReactNode } from "react";
import { Link, useLocation } from "react-router";

import { useAssistant } from "@/components/dashboard/assistant";
import { useMediaQuery } from "@/components/dashboard/crud/use-media-query";
import { PHONE_QUERY } from "@/components/dashboard/drawer/drawer-model";
import { navItemById } from "@/components/dashboard/nav";
import { Pictogram } from "@/components/dashboard/pictogram";
import { StaffAvatar } from "@/components/dashboard/staff-avatar";
import { useCanOpen } from "@/lib/access";
import { useConsoleSession } from "@/lib/console-session";
import { useLabel, useT } from "@/lib/i18n";

import { useActivityBadge } from "../activity";
import { AiMark } from "../ai-mark";
import { OPEN_HELP_EVENT, OPEN_PALETTE_EVENT } from "../events";
import { useAccountEvents } from "../settings-window/account-events";

import { bottomBarSections, moreHolds } from "./bottom-bar-model";
import { useConsoleLayout } from "./rail/layout-data";
import { applyLayout } from "./rail/layout-model";
import { usePanelRegistered, usePanelSlot } from "./panel-slot";
import { useRailCounts } from "./rail/rail-data";
import { useCountName } from "./rail/rail-count";
import { AccountSheet } from "./rail/rail-foot";
import { PhoneSheet } from "./phone-sheet";
import {
  buildRail,
  countText,
  railPosition,
  railSections,
  type RailCount,
  type RailSection,
} from "./rail/rail-model";

/*
 * The phone's bottom bar (R1-15), under the new shell and below 640 px only. Home first, then the
 * person's sections in rail order (four slots), then "More": a sheet holding the panels the top bar
 * gives up on a phone (search, Activity, Assistant, Help), the account, and the whole rail. The
 * current section is marked with a bar above its icon as well as weight and colour; each target is
 * at least 44 px tall and the bar keeps the home indicator's safe area under it.
 */

/** Space the page keeps clear of the bar (the bar's height; the safe area is added by the page). */
export const BOTTOM_BAR_HEIGHT = "3.5rem";

const TARGET =
  "relative flex min-h-14 w-full min-w-0 flex-col items-center justify-center gap-0.5 px-1 type-caption outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus";

/** Mounts the bar on a phone only; the hooks it needs (access, counts, panels) load with it. */
export function BottomBar(): JSX.Element | null {
  const phone = useMediaQuery(PHONE_QUERY);
  return phone ? <PhoneBar /> : null;
}

function CountDot({ count }: { count: RailCount | null }) {
  if (!count) return null;
  return (
    <span
      aria-hidden
      className={clsx(
        "absolute top-1.5 ms-4 min-w-4 rounded-full px-1 text-center type-caption leading-4",
        count.look === "overdue"
          ? "border border-danger text-danger"
          : "bg-accent text-accent-foreground",
      )}
    >
      {countText(count.value)}
    </span>
  );
}

function PhoneBar(): JSX.Element {
  const t = useT();
  const canOpen = useCanOpen();
  const countName = useCountName();
  const { pathname, search } = useLocation();
  const { counts, feeds } = useRailCounts(canOpen);
  // The person's saved layout (R1-24): the phone bar follows the same section order and hidden pages.
  const { layout } = useConsoleLayout();
  const sections = useMemo(
    () => railSections(applyLayout(buildRail({ canOpen, counts }), layout)),
    [canOpen, counts, layout],
  );
  const position = railPosition(pathname, search);
  const bar = bottomBarSections(sections);
  const moreCurrent = moreHolds(sections, position?.sectionId ?? null);

  const [more, setMore] = useState(false);
  const [account, setAccount] = useState(false);
  // Requests for the account menu (the events the rail foot listens to on desktop) open its sheet.
  const openAccount = useCallback(() => {
    setMore(false);
    setAccount(true);
  }, [setMore, setAccount]);
  useAccountEvents(openAccount);

  const name = (s: RailSection) => t.dynamic(`nav.section.${s.id}`, s.id);

  return (
    <>
      {feeds}
      <nav
        aria-label={t("console.shell.bottomBar")}
        className="fixed inset-x-0 bottom-0 z-30 border-t border-separator bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur contrast-more:bg-background [@media(prefers-reduced-transparency:reduce)]:bg-background [@media(prefers-reduced-transparency:reduce)]:backdrop-blur-none sm:hidden"
        data-testid="bottom-bar"
      >
        <ul
          className="grid"
          style={{ gridTemplateColumns: `repeat(${bar.length + 1}, minmax(0, 1fr))` }}
        >
          {bar.map((s) => {
            const current = position?.sectionId === s.id;
            const text = name(s);
            return (
              <li key={s.id} className="min-w-0">
                <Link
                  aria-current={current ? "page" : undefined}
                  aria-label={countName(text, s.count)}
                  className={clsx(TARGET, current ? "font-semibold text-foreground" : "text-muted")}
                  data-testid={`bottom-bar-${s.id}`}
                  to={s.href}
                >
                  {current ? (
                    <span
                      aria-hidden
                      className="absolute inset-x-3 top-0 h-0.5 rounded-full bg-accent"
                    />
                  ) : null}
                  <Pictogram name={s.pictogram} size={22} />
                  <CountDot count={s.count} />
                  <span className="block max-w-full truncate">{text}</span>
                </Link>
              </li>
            );
          })}
          <li className="min-w-0">
            <button
              aria-current={moreCurrent ? "page" : undefined}
              aria-expanded={more}
              aria-haspopup="dialog"
              className={clsx(TARGET, moreCurrent ? "font-semibold text-foreground" : "text-muted")}
              data-testid="bottom-bar-more"
              type="button"
              onClick={() => setMore(true)}
            >
              {moreCurrent ? (
                <span
                  aria-hidden
                  className="absolute inset-x-3 top-0 h-0.5 rounded-full bg-accent"
                />
              ) : null}
              <Ellipsis aria-hidden className="size-[22px]" />
              <span className="block max-w-full truncate">{t("console.shell.more")}</span>
            </button>
          </li>
        </ul>
      </nav>
      <MoreSheet
        isOpen={more}
        sections={sections}
        currentSectionId={position?.sectionId ?? null}
        currentItemId={position?.itemId ?? null}
        onAccount={openAccount}
        onOpenChange={setMore}
      />
      <AccountSheet isOpen={account} onOpenChange={setAccount} />
    </>
  );
}

const ROW =
  "flex min-h-11 w-full items-center gap-3 rounded-control px-3 text-start type-small outline-none hover:bg-default focus-visible:outline-2 focus-visible:outline-focus";

function ActionRow({
  icon,
  label,
  testId,
  onPress,
}: {
  icon: ReactNode;
  label: string;
  testId: string;
  onPress: () => void;
}) {
  return (
    <li>
      <button className={ROW} data-testid={testId} type="button" onClick={onPress}>
        <span aria-hidden className="flex size-5 shrink-0 items-center justify-center text-muted">
          {icon}
        </span>
        <span className="min-w-0 flex-1 truncate font-medium">{label}</span>
      </button>
    </li>
  );
}

/** The More sheet: the panels, the account, then the whole rail by section (the Grouped model). */
function MoreSheet({
  isOpen,
  sections,
  currentSectionId,
  currentItemId,
  onAccount,
  onOpenChange,
}: {
  isOpen: boolean;
  sections: readonly RailSection[];
  currentSectionId: string | null;
  currentItemId: string | null;
  onAccount: () => void;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useT();
  const label = useLabel();
  const countName = useCountName();
  const slot = usePanelSlot();
  const assistant = useAssistant();
  const activity = usePanelRegistered("activity");
  const badge = useActivityBadge();
  const { me } = useConsoleSession();
  const close = () => onOpenChange(false);
  // Let the sheet leave before the thing it opens appears.
  const then = (run: () => void) => () => {
    close();
    setTimeout(run, 0);
  };
  const userName = me ? fullName(me.user) : "";

  return (
    <PhoneSheet
      ariaLabel={t("console.shell.more")}
      isOpen={isOpen}
      testId="more-sheet"
      onOpenChange={onOpenChange}
    >
      <div className="flex flex-col gap-3 px-3 pt-1">
        <ul aria-label={t("console.shell.morePanels")} className="flex flex-col gap-0.5">
          <ActionRow
            icon={<Magnifier className="size-5" />}
            label={t("console.shell.moreSearch")}
            testId="more-search"
            onPress={then(() => window.dispatchEvent(new Event(OPEN_PALETTE_EVENT)))}
          />
          {activity ? (
            <ActionRow
              icon={<Pulse className="size-5" />}
              label={badge.label}
              testId="more-activity"
              onPress={then(() => slot.toggle("activity"))}
            />
          ) : null}
          <ActionRow
            icon={<AiMark size={18} />}
            label={t("console.shell.panelAssistant")}
            testId="more-assistant"
            onPress={then(() => assistant.toggle())}
          />
          <ActionRow
            icon={<CircleQuestion className="size-5" />}
            label={t("console.shell.panelHelp")}
            testId="more-help"
            onPress={then(() => window.dispatchEvent(new Event(OPEN_HELP_EVENT)))}
          />
        </ul>

        {me ? (
          <Button
            aria-label={t("console.shell.accountOf", { name: userName })}
            className="h-auto min-h-11 w-full justify-start gap-3 px-3 py-1"
            data-testid="more-account"
            variant="secondary"
            onPress={onAccount}
          >
            <StaffAvatar
              avatar={me.user.avatar}
              className="size-8"
              name={userName}
              role={avatarRoleFor(me.consoleRole ?? "viewer")}
              seed={me.user.id}
              userId={me.user.id}
            />
            <span className="min-w-0 flex-1 truncate text-start type-small font-semibold">
              {userName}
            </span>
            <ChevronRight aria-hidden className="size-4 text-muted rtl:-scale-x-100" />
          </Button>
        ) : null}

        <nav aria-label={t("console.shell.consoleSections")} className="flex flex-col gap-3">
          {sections.map((s) => {
            const text = t.dynamic(`nav.section.${s.id}`, s.id);
            return (
              <section key={s.id} aria-label={text} className="flex flex-col gap-0.5">
                <p className="flex items-center gap-2 px-3 type-caption font-semibold text-muted">
                  <Pictogram name={s.pictogram} size={16} />
                  <span className="min-w-0 truncate">{text}</span>
                </p>
                <ul className="flex flex-col gap-0.5">
                  {s.pages.map((p) => {
                    const item = navItemById(p.id);
                    if (!item) return null;
                    const page = label("nav.item", item.id, item.label);
                    const current =
                      p.itemIds.includes(currentItemId ?? "") && currentSectionId === s.id;
                    return (
                      <li key={p.id}>
                        <Link
                          aria-current={current ? "page" : undefined}
                          aria-label={countName(page, p.count)}
                          className={clsx(ROW, current && "bg-default font-semibold")}
                          data-testid={`more-page-${p.id}`}
                          to={p.href}
                          onClick={close}
                        >
                          <span className="min-w-0 flex-1 truncate">{page}</span>
                          {p.count ? (
                            <span aria-hidden className="type-caption text-muted">
                              {countText(p.count.value)}
                            </span>
                          ) : null}
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </section>
            );
          })}
        </nav>
      </div>
    </PhoneSheet>
  );
}
