import { Modal } from "@heroui/react";
import { useMemo, useRef, useState, type ReactNode } from "react";
import { Navigate, useLocation, useNavigate } from "react-router";

import { PageHelpProvider } from "@/components/dashboard/help/page-help";
import { navItemById } from "@/components/dashboard/nav";
import {
  createDraftCountStore,
  DraftCountContext,
  SaveBarHostContext,
} from "@/components/dashboard/settings/kit";
import { lastRoute } from "@/components/dashboard/settings/last-route";
import { settingsHref } from "@/components/dashboard/settings/registry";
import { SettingsScopeProvider } from "@/components/dashboard/settings/scope";
import {
  SettingsHeaderHostContext,
  settingsItemIdOf,
  type SettingsHeaderHost,
} from "@/components/dashboard/settings/settings-page-header";
import {
  FRAMEWORK_PAGES,
  SALES_SECTIONS,
  searchSettings,
  settingsRouteOf,
} from "@/components/dashboard/settings/framework/model";
import { settingOffered } from "@/components/dashboard/settings/framework/module-gate";
import { useCanOpen } from "@/lib/access";
import { moduleOn } from "@/lib/config";
import { useI18n } from "@/lib/i18n";
import { useLiveModulesVersion } from "@/lib/remote-config";

import { AcademyBody } from "./academy-body";
import { SettingsBackdropFrame } from "./backdrop";
import { useFoundRow } from "./found-row";
import {
  closeTarget,
  indexTarget,
  resolveAddress,
  rowHref,
  visibleAcademyPages,
  youHref,
  type SettingsWindowKind,
} from "./model";
import { SettingsNav, type FrameworkHit } from "./settings-nav";
import { useSettingsAccess } from "./use-settings-access";
import { WindowSwitchNote } from "./window-switch";
import { YouBody } from "./you-body";

/*
 * Settings as one window over the page (R1-06; ui.md 5e "Settings, split in two", 5g overlays). A
 * HeroUI Modal dialog with the scrim: focus goes in and comes back, Escape closes, and a form with
 * unsaved edits asks first (its ContextualSaveBar blocks the navigation that closing is). The page
 * behind is the last console page (or Home on a cold load), drawn by the router (`backdrop`).
 *
 * Addresses do not change (plan 6.4): `/settings/<page>` is an Academy section as today, `/me`,
 * `/me/security` and `/me/notifications` open "Your settings" on that page, and `/settings/you/<page>`
 * is the new address of the You pages. A row's address adds `#<row>` (the found row).
 *
 * The window has its own page-help drawer (ACA-2373): "Learn more" in a page header, a page's ⓘ
 * and a field's "Learn more" open it as an overlay OF this dialog. The console's drawer belongs to
 * the shell, outside the dialog, so the dialog's focus trap would take focus back from it. The drawer's "Ask the
 * assistant" footer is hidden here for the same reason: that panel is the shell's too.
 *
 * Under the old shell this file is never loaded: the router picks `SettingsLayout` with the flag off.
 */

export function SettingsWindowLayout({ backdrop }: { backdrop: ReactNode }) {
  return (
    <SettingsScopeProvider>
      <Window backdrop={backdrop} />
    </SettingsScopeProvider>
  );
}

function Window({ backdrop }: { backdrop: ReactNode }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const canOpen = useCanOpen();
  const access = useSettingsAccess();
  const modulesVersion = useLiveModulesVersion();
  const [query, setQuery] = useState("");
  // The save bar's count of changed fields belongs to this window, not to the app.
  const [draftCounts] = useState(createDraftCountStore);
  const [saveHost, setSaveHost] = useState<HTMLElement | null>(null);
  const [titleHost, setTitleHost] = useState<HTMLElement | null>(null);
  const [actionsHost, setActionsHost] = useState<HTMLElement | null>(null);
  const headerHost = useMemo<SettingsHeaderHost>(
    () => ({ title: titleHost, actions: actionsHost }),
    [titleHost, actionsHost],
  );
  const body = useRef<HTMLDivElement | null>(null);
  const found = useFoundRow(body);

  const address = resolveAddress(pathname, settingsItemIdOf) ?? {
    window: "index" as const,
  };

  const pages = useMemo(
    () =>
      visibleAcademyPages(access.ids, (navId) => {
        const nav = navItemById(navId);
        return !!nav && canOpen(nav.href);
      }),
    [access.ids, canOpen],
  );

  // Spec 049 search: individual settings by label, description and keywords, in this language.
  const hits = useMemo<FrameworkHit[]>(
    () =>
      searchSettings(
        query,
        (k) => t.dynamic(k, k),
        new Set([
          ...FRAMEWORK_PAGES,
          ...SALES_SECTIONS.filter((s) => !s.groups).map((s) => s.page),
        ]),
        // Not the settings of a module that is off for this academy (the community's, F2).
        (k) => settingOffered(k, moduleOn),
      ).map((h) => ({
        key: h.key,
        label: h.label,
        section: t.dynamic(`settingPage.${h.page}`, h.page),
        href: rowHref(`/settings/${settingsRouteOf(h.page)}`, `setting-${h.key}`),
      })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [query, t, modulesVersion],
  );

  const close = () => void navigate(closeTarget(lastRoute()));

  // `/settings` lands where the settings shell's own redirect did (Account for owners, else General).
  if (address.window === "index") {
    if (access.loading) return <Backdrop>{backdrop}</Backdrop>;
    const to = access.academy
      ? indexTarget(access.showTenant, access.ids, access.first?.id ?? null)
      : null;
    return <Navigate replace to={to ?? youHref("profile")} />;
  }

  // An Academy address for a person with no Academy settings: "Your settings" alone (server decides).
  if (address.window === "academy" && !access.loading && !access.academy)
    return <Navigate replace to={youHref("profile")} />;

  const kind: SettingsWindowKind = address.window;
  const activePage = address.page;
  const activeItem = address.window === "academy" ? address.item : null;
  const page =
    address.window === "academy" ? (pages.find((p) => p.page.id === address.page) ?? null) : null;

  const onKind = (next: SettingsWindowKind) => {
    if (next === kind) return;
    if (next === "you") void navigate(youHref("profile"));
    else if (access.first)
      void navigate(
        indexTarget(access.showTenant, access.ids, access.first.id) ?? settingsHref(access.first),
      );
  };

  return (
    <>
      <Backdrop>{backdrop}</Backdrop>
      <Modal.Backdrop
        isOpen
        onOpenChange={(open) => {
          if (!open) close();
        }}
      >
        {/* A large panel, about 1,280 px wide and nearly the full height (ACA-2644, board
            BrandStudio): every settings page gets the room; a phone keeps the whole screen. */}
        <Modal.Container className="sm:p-5" size="lg">
          <Modal.Dialog
            aria-label={t("settingsWindow.title")}
            className="h-[calc(100dvh-2.5rem)] w-[min(80rem,calc(100vw-2.5rem))] max-w-none overflow-hidden p-0 max-sm:h-dvh max-sm:w-full max-sm:rounded-none"
            data-testid="settings-window"
          >
            <PageHelpProvider askAssistant={false}>
              <div className="flex min-h-0 flex-1 flex-col md:flex-row">
                <aside className="flex max-h-[45%] w-full shrink-0 flex-col gap-3 border-separator bg-surface p-3 max-md:border-b md:max-h-none md:w-72 md:border-e">
                  <h2 className="type-h3 px-1 pt-1">{t("settingsWindow.title")}</h2>
                  <SettingsNav
                    academyAllowed={access.academy}
                    activeItem={activeItem}
                    activePage={activePage}
                    hits={hits}
                    kind={kind}
                    pages={pages}
                    query={query}
                    onKind={onKind}
                    onQuery={setQuery}
                  />
                  {/* The boards' footnote under the list: who sees the Academy side. */}
                  {access.academy ? <WindowSwitchNote /> : null}
                </aside>
                <DraftCountContext.Provider value={draftCounts}>
                  <SaveBarHostContext.Provider value={saveHost}>
                    <SettingsHeaderHostContext.Provider value={headerHost}>
                      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
                        {/* One header row (the board): the crumb over the page's title and its "i", the page's
                          actions, then the close button last. Pages hand their title and actions to the hosts. */}
                        <div className="flex shrink-0 items-start gap-3 px-4 pt-5 pb-4 sm:px-7 sm:pt-6">
                          <div className="flex min-w-0 flex-1 flex-col gap-1">
                            <span className="type-small text-muted" data-testid="settings-crumb">
                              {t(
                                kind === "you"
                                  ? "settingsWindow.switch.you"
                                  : "settingsWindow.switch.academy",
                              )}
                            </span>
                            <div ref={setTitleHost} className="min-w-0 empty:hidden" />
                          </div>
                          <div
                            ref={setActionsHost}
                            className="flex shrink-0 flex-wrap items-center gap-2 empty:hidden"
                          />
                          <Modal.CloseTrigger
                            aria-label={t("settingsWindow.close")}
                            className="static size-9 shrink-0 pointer-coarse:size-11"
                          />
                        </div>
                        <div
                          ref={body}
                          className="flex min-h-0 min-w-0 flex-1 flex-col gap-4 overflow-y-auto px-4 pb-4 sm:px-7"
                          data-testid="settings-window-body"
                        >
                          {kind === "you" && address.window === "you" ? (
                            <YouBody page={address.page} />
                          ) : (
                            <AcademyBody activeItem={activeItem} canOpen={canOpen} page={page} />
                          )}
                          {/* The save bar of an Academy page floats here, at the foot of the body, never
                            under the scrim and never pushing the layout. */}
                          <div
                            ref={setSaveHost}
                            className="sticky bottom-4 mt-auto flex w-[min(38.75rem,100%)] shrink-0 flex-col self-center empty:hidden"
                            data-testid="settings-save-bar-host"
                          />
                        </div>
                      </div>
                    </SettingsHeaderHostContext.Provider>
                  </SaveBarHostContext.Provider>
                </DraftCountContext.Provider>
              </div>
              <p aria-live="polite" className="sr-only" role="status">
                {found
                  ? t("settingsWindow.found", {
                      label: found,
                      section: t.dynamic(
                        `settingsWindow.page.${kind === "you" ? "you." : ""}${activePage ?? ""}`,
                        activePage ?? "",
                      ),
                    })
                  : ""}
              </p>
            </PageHelpProvider>
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
    </>
  );
}

/** The page behind the window, in the shell's own page frame (`backdrop.tsx`). */
const Backdrop = SettingsBackdropFrame;
