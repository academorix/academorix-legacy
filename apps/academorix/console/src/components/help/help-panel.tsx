import type { SupportTicketCategory } from "@academorix/api";
import { useHelpForRoute } from "@academorix/api/react";
import { STATUS_URL } from "@academorix/domain";
import { useTrack } from "@academorix/analytics/react";
import {
  ArrowUpRightFromSquare,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  ArrowRotateLeft,
  CirclePlay,
  CircleQuestion,
  Comment,
  FileText,
  Keyboard,
  ListUl,
  Magnifier,
  Pulse,
  ShieldKeyhole,
  Smartphone,
  Sparkles,
  Star,
  Xmark,
} from "@gravity-ui/icons";
import { Sheet } from "@heroui-pro/react/sheet";
import { Button, Chip, Label, SearchField } from "@heroui/react";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Link, useLocation } from "react-router";

import { useOptionalAssistant } from "@/components/dashboard/assistant";
import { AppLinks } from "@/components/dashboard/apps/get-apps";
import { OverlaySheet, useOverlayLayer } from "@/components/dashboard/drawer";
import { ErrorNote, RowsSkeleton } from "@/components/dashboard/ui";
import { ShortcutsSheet } from "@/components/platform/command-center/shortcuts-sheet";
import { OPEN_HELP_EVENT } from "@/components/platform/events";
import { hasPageHelp, usePageHelp } from "@/components/platform/page-info";
import { useStories } from "@/components/platform/story-host";
import { WhatsNewOnDemand, useConsoleWhatsNew } from "@/components/platform/whats-new";
import { useOpenPageHelp } from "@/components/dashboard/help/page-help";
import { useI18n, useTn } from "@/components/i18n/i18n";
import { helpSearchHref } from "@/functions/help-shell.function";

import { ContactSupportForm } from "./contact-form";
import { MyRequests, RequestThread } from "./my-requests";
import { PremiumRouting } from "./premium-routing";

/*
 * Help & support (spec 046, criteria 6.1, 6.2, 6.6, 7.3): a top-bar button on every console
 * route opens this panel — articles for the current page (or, when there are none, the Help
 * Centre search instead of an empty list), the Help Centre, System status (ACA-2938, the public
 * status page), Contact support, My requests (the
 * member's tickets and their threads, row 2.50), Grant support access, the Support access page
 * and Get the apps (also the account menu's entry). Opening it records `help_opened`.
 *
 * Board "Panels" (ACA-3739): a "Search help" field at the top (the Help Centre's search, when one is
 * set), an "Ask the Assistant how" row (it opens the Assistant, which already knows the page), and a
 * foot with "Keyboard shortcuts" and "What's new" with its count. Both open from here (the
 * shortcuts sheet and `WhatsNewOnDemand`), so they work in either shell.
 */

type View = "home" | "contact" | "requests" | "ticket" | "apps";

const EXTERNAL = "noopener noreferrer";

/** The top-bar trigger + its panel. */
export function HelpButton({ wide }: { wide: boolean }) {
  const { t } = useI18n();
  const { pathname } = useLocation();
  const track = useTrack();
  const [open, setOpen] = useState(false);
  // Each opening mounts a fresh panel, so it starts at its home view.
  const [opening, setOpening] = useState(0);
  // Settings → Billing's "Contact billing" opens straight on the form with its category.
  const [contact, setContact] = useState<SupportTicketCategory | null>(null);
  // The account menu's "Get the apps" opens straight on that view.
  const [first, setFirst] = useState<View>("home");
  // The panel foot's "What's new": the newest release, after the panel closes.
  const [whatsNew, setWhatsNew] = useState(false);
  // The panel foot's "Keyboard shortcuts".
  const [shortcuts, setShortcuts] = useState(false);
  const show = useCallback(
    (category: "panel" | "story", to: SupportTicketCategory | null = null, view: View = "home") => {
      setOpening((n) => n + 1);
      setContact(to);
      setFirst(view);
      setOpen(true);
      track("help_opened", { route: pathname, category });
    },
    [pathname, track],
  );
  // ⌘K "Help", the page-title info button and a tour's "Learn more" all ask by event.
  useEffect(() => {
    const onOpen = (e: Event) => {
      const d = (
        e as CustomEvent<{
          category?: "panel" | "story";
          contact?: SupportTicketCategory;
          view?: "apps";
        }>
      ).detail;
      show(d?.category ?? "panel", d?.contact ?? null, d?.view === "apps" ? "apps" : "home");
    };
    window.addEventListener(OPEN_HELP_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_HELP_EVENT, onOpen);
  }, [show]);
  return (
    <>
      <Button
        isIconOnly
        aria-expanded={open}
        aria-label={t("support.help.open")}
        className={wide ? "size-9 shrink-0" : "size-11 shrink-0 sm:size-9"}
        data-testid="help-button"
        size="sm"
        variant="ghost"
        onPress={() => show("panel")}
      >
        <CircleQuestion aria-hidden className="size-4" />
      </Button>
      <HelpPanel
        key={opening}
        contact={contact}
        first={first}
        isOpen={open}
        onOpenChange={setOpen}
        onShortcuts={() => setShortcuts(true)}
        onWhatsNew={() => setWhatsNew(true)}
      />
      <WhatsNewOnDemand isOpen={whatsNew} onClose={() => setWhatsNew(false)} />
      {shortcuts ? <ShortcutsSheet isOpen onOpenChange={setShortcuts} /> : null}
    </>
  );
}

function HelpPanel({
  isOpen,
  onOpenChange,
  contact,
  first,
  onShortcuts,
  onWhatsNew,
}: {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  contact: SupportTicketCategory | null;
  first: View;
  onShortcuts: () => void;
  onWhatsNew: () => void;
}) {
  const { t } = useI18n();
  const [view, setView] = useState<View>(contact ? "contact" : first);
  const [ticketId, setTicketId] = useState<string | null>(null);
  const title =
    view === "contact"
      ? t("support.ticket.title")
      : view === "requests" || view === "ticket"
        ? t("support.requests.title")
        : view === "apps"
          ? t("console.apps.title")
          : t("support.help.title");

  return (
    <OverlaySheet ariaLabel={title} isOpen={isOpen} size="md" onOpenChange={onOpenChange}>
      <HelpPanelContent
        contact={contact}
        enabled={isOpen}
        ticketId={ticketId}
        title={title}
        view={view}
        onOpenTicket={(id) => {
          setTicketId(id);
          setView("ticket");
        }}
        onShortcuts={onShortcuts}
        onView={setView}
        onWhatsNew={onWhatsNew}
      />
    </OverlaySheet>
  );
}

/** Inside the sheet's layer: × and Back ask "Discard unsaved changes?" over a drafted form. */
function HelpPanelContent({
  view,
  onView,
  title,
  enabled,
  contact,
  ticketId,
  onOpenTicket,
  onShortcuts,
  onWhatsNew,
}: {
  view: View;
  onView: (v: View) => void;
  title: string;
  enabled: boolean;
  contact: SupportTicketCategory | null;
  ticketId: string | null;
  onOpenTicket: (id: string) => void;
  onShortcuts: () => void;
  onWhatsNew: () => void;
}) {
  const { t } = useI18n();
  const layer = useOverlayLayer();
  /** After a send / a followed link: nothing left to lose, close without asking. */
  const done = () => layer.forceClose();

  return (
    <>
      <Sheet.Header className="flex flex-row items-center gap-2 border-b border-separator pt-[max(1rem,env(safe-area-inset-top))] pb-3">
        {view !== "home" ? (
          <Button
            isIconOnly
            aria-label={t("support.console.back")}
            className="-ms-1.5 size-11 shrink-0 sm:size-9"
            size="sm"
            variant="ghost"
            onPress={() => layer.guard(() => onView(view === "ticket" ? "requests" : "home"))}
          >
            <ChevronLeft aria-hidden className="size-4 rtl:-scale-x-100" />
          </Button>
        ) : (
          <span
            aria-hidden
            className="grid size-9 shrink-0 place-items-center rounded-surface bg-surface-secondary"
          >
            <CircleQuestion className="size-4" />
          </span>
        )}
        <Sheet.Heading className="type-h3 min-w-0 flex-1 truncate">{title}</Sheet.Heading>
        <Button
          isIconOnly
          aria-label={t("support.console.close")}
          className="-me-1.5 size-11 shrink-0 sm:size-9"
          size="sm"
          variant="ghost"
          onPress={() => layer.requestClose()}
        >
          <Xmark aria-hidden className="size-4" />
        </Button>
      </Sheet.Header>
      <Sheet.Body className="min-h-0 flex-1 overflow-y-auto px-5 py-5">
        {view === "contact" ? (
          <ContactSupportForm initialCategory={contact} onDone={done} />
        ) : view === "requests" ? (
          <MyRequests enabled={enabled} onOpen={onOpenTicket} />
        ) : view === "ticket" && ticketId ? (
          <RequestThread id={ticketId} />
        ) : view === "apps" ? (
          <div className="space-y-4">
            <p className="type-small text-muted">{t("console.apps.body")}</p>
            <AppLinks area="help" />
          </div>
        ) : (
          <HelpHome enabled={enabled} onClose={done} onView={onView} />
        )}
      </Sheet.Body>
      {view === "home" ? (
        <HelpFoot
          onShortcuts={() => {
            done();
            onShortcuts();
          }}
          onWhatsNew={() => {
            done();
            onWhatsNew();
          }}
        />
      ) : null}
    </>
  );
}

const TINTS = {
  accent: "bg-accent-soft text-accent-soft-foreground",
  success: "bg-success-soft text-success-soft-foreground",
  warning: "bg-warning-soft text-warning-soft-foreground",
} as const;

/**
 * A full-width action card: a tinted icon tile, a title and a one-line description. Tints are
 * the soft semantic pairs (AA-gated); the icon and the words carry the meaning, not the tint.
 */
function ActionCard({
  title,
  description,
  icon,
  tint,
  onPress,
  to,
  testId,
}: {
  title: string;
  description: string;
  icon: ReactNode;
  tint: keyof typeof TINTS;
  onPress: () => void;
  /** A page: the card is a link. */
  to?: string;
  testId: string;
}) {
  const body = (
    <>
      <span
        aria-hidden
        className={`grid size-12 shrink-0 place-items-center rounded-surface ${TINTS[tint]}`}
      >
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="type-body block font-semibold">{title}</span>
        <span className="type-small block text-muted">{description}</span>
      </span>
      <ChevronRight aria-hidden className="size-4 shrink-0 text-muted rtl:-scale-x-100" />
    </>
  );
  const cls =
    "flex min-h-16 w-full items-center gap-4 rounded-control border border-separator bg-surface p-3 text-start transition-colors hover:bg-surface-secondary focus-visible:outline-2 focus-visible:outline-focus";
  return to ? (
    <Link className={cls} data-testid={testId} to={to} onClick={onPress}>
      {body}
    </Link>
  ) : (
    <button className={cls} data-testid={testId} type="button" onClick={onPress}>
      {body}
    </button>
  );
}

/**
 * "About this page": the page's one help record (`usePageHelp`, the same the info card beside the
 * title reads): summary, up to three actions, guide, video and the tour replay. Not drawn when the
 * page declares nothing.
 */
function ThisPage({ onClose }: { onClose: () => void }) {
  const { t } = useI18n();
  const { pathname } = useLocation();
  const help = usePageHelp();
  const openGuide = useOpenPageHelp();
  const stories = useStories();
  if (!hasPageHelp(help)) return null;
  const story = help.tour ? (stories?.storyFor(pathname) ?? null) : null;
  const guide = help.helpId && openGuide ? help.helpId : null;
  return (
    <section aria-labelledby="help-this-page" className="space-y-3" data-testid="help-this-page">
      <h3 className="type-label text-muted" id="help-this-page">
        {t("support.help.thisPage")}
      </h3>
      {help.summary ? <p className="type-small">{help.summary}</p> : null}
      {help.actions.length > 0 ? (
        <div className="space-y-1">
          <p className="type-small font-semibold">{t("pageInfo.actions")}</p>
          <ul className="flex flex-col">
            {help.actions.map((a) => (
              <li key={a.href}>
                <Link
                  className="type-small inline-flex min-h-11 items-center text-link underline-offset-4 hover:underline sm:min-h-8"
                  to={a.href}
                  onClick={onClose}
                >
                  {a.label}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {guide || help.guide || help.video || story ? (
        <div className="flex flex-wrap gap-2">
          {guide ? (
            <Button
              size="sm"
              variant="secondary"
              onPress={() => {
                onClose();
                openGuide?.({ page: guide });
              }}
            >
              <FileText aria-hidden className="size-4" />
              {t("pageInfo.guide")}
            </Button>
          ) : help.guide ? (
            <Link className="button button--secondary button--sm" to={help.guide} onClick={onClose}>
              <FileText aria-hidden className="size-4" />
              {t("pageInfo.guide")}
            </Link>
          ) : null}
          {help.video ? (
            <a
              className="button button--secondary button--sm"
              href={help.video}
              rel={EXTERNAL}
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
              onPress={() => {
                onClose();
                stories?.open(story, "info_button");
              }}
            >
              <ArrowRotateLeft aria-hidden className="size-4 rtl:-scale-x-100" />
              {t("pageInfo.tour")}
            </Button>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

function HelpHome({
  enabled,
  onView,
  onClose,
}: {
  enabled: boolean;
  onView: (v: View) => void;
  onClose: () => void;
}) {
  const { t, locale } = useI18n();
  const tn = useTn();
  const { pathname } = useLocation();
  const help = useHelpForRoute(pathname, locale, { enabled });
  const data = help.data;
  // No Help Centre address set (the default, ACA-2124): no articles, search or Help Centre link.
  const noCentre = data !== undefined && !data.helpCentreUrl;
  const assistant = useOptionalAssistant();

  return (
    <div className="space-y-8">
      {data?.searchUrl ? <SearchHelp searchUrl={data.searchUrl} /> : null}
      {assistant ? (
        <ActionCard
          description={t("console.helpShell.assistant.hint")}
          icon={<Sparkles aria-hidden className="size-5" />}
          testId="help-ask-assistant"
          tint="accent"
          title={t("console.helpShell.assistant.title")}
          onPress={() => {
            onClose();
            assistant.open({ prompt: t("console.helpShell.assistant.prompt"), send: false });
          }}
        />
      ) : null}
      <ThisPage onClose={onClose} />
      {noCentre ? null : (
        <section aria-labelledby="help-articles" className="space-y-2">
          <h3 className="type-label text-muted" id="help-articles">
            {t("support.help.articles")}
          </h3>
          {help.isError && !help.data ? (
            <ErrorNote error={help.error} onRetry={() => void help.refetch()} />
          ) : help.isPending ? (
            <RowsSkeleton label={t("support.help.articles")} rows={3} />
          ) : data && data.articles.length > 0 ? (
            <ul className="space-y-1">
              {data.articles.map((a) => (
                <li key={a.id}>
                  <a
                    className="type-body flex min-h-11 items-center gap-2 rounded-control px-2 hover:bg-surface-secondary focus-visible:outline-2 focus-visible:outline-focus sm:min-h-9"
                    href={a.url}
                    rel={EXTERNAL}
                    target="_blank"
                  >
                    <BookOpen aria-hidden className="size-4 shrink-0 text-muted" />
                    <span className="min-w-0 flex-1 py-1.5" dir="auto">
                      <span className="block">{a.title}</span>
                      {a.summary ? (
                        <span className="type-caption line-clamp-2 block text-muted">
                          {a.summary}
                        </span>
                      ) : null}
                    </span>
                    <ArrowUpRightFromSquare
                      aria-hidden
                      className="size-3.5 shrink-0 text-muted rtl:-scale-x-100"
                    />
                  </a>
                </li>
              ))}
            </ul>
          ) : (
            // No articles for this page (or help couldn't load): the Help Centre search instead.
            <div className="space-y-2 rounded-surface border border-separator p-3">
              <p className="type-small text-muted">{t("support.help.noArticles")}</p>
              {data?.searchUrl ? (
                <a
                  className="inline-flex min-h-11 items-center gap-2 type-small font-semibold underline-offset-4 hover:underline sm:min-h-9"
                  href={data.searchUrl}
                  rel={EXTERNAL}
                  target="_blank"
                >
                  <Magnifier aria-hidden className="size-4" />
                  {t("support.help.searchCentre")}
                </a>
              ) : null}
            </div>
          )}
          {data?.helpCentreUrl ? (
            <a
              className="inline-flex min-h-11 items-center gap-2 type-small font-semibold underline-offset-4 hover:underline sm:min-h-9"
              href={data.helpCentreUrl}
              rel={EXTERNAL}
              target="_blank"
            >
              <ArrowUpRightFromSquare aria-hidden className="size-4 rtl:-scale-x-100" />
              {t("support.help.centre")}
            </a>
          ) : null}
        </section>
      )}

      {/* ACA-2938: the public status page, always (it answers when the console cannot). */}
      <a
        className="inline-flex min-h-11 items-center gap-2 type-small font-semibold underline-offset-4 hover:underline sm:min-h-9"
        data-testid="help-system-status"
        href={STATUS_URL}
        rel={EXTERNAL}
        target="_blank"
      >
        <Pulse aria-hidden className="size-4" />
        {t("support.help.systemStatus")}
      </a>

      <section aria-label={t("support.help.actions")} className="flex flex-col gap-3">
        <PremiumRouting enabled={enabled} />
        <ActionCard
          description={t("support.help.contactHint")}
          icon={<Comment aria-hidden className="size-5" />}
          testId="help-contact"
          tint="accent"
          title={t("support.help.contact")}
          onPress={() => onView("contact")}
        />
        <ActionCard
          description={t("support.help.requestsHint")}
          icon={<ListUl aria-hidden className="size-5" />}
          testId="help-requests"
          tint="success"
          title={t("support.requests.title")}
          onPress={() => onView("requests")}
        />
        <ActionCard
          description={t("console.apps.banner.body")}
          icon={<Smartphone aria-hidden className="size-5" />}
          testId="help-get-apps"
          tint="accent"
          title={t("console.apps.menu")}
          onPress={() => onView("apps")}
        />
        {/* One entry for "grant support access" and "support access": the page lists the grants
            and has Grant support access as its primary action. */}
        <ActionCard
          description={t("support.help.accessHint")}
          icon={<ShieldKeyhole aria-hidden className="size-5" />}
          testId="help-support-access"
          tint="warning"
          title={t("support.help.manageAccess")}
          to="/help/support-access"
          onPress={onClose}
        />
      </section>

      {/* Where support runs (ACA-2838): Zoho Desk is the support desk behind Contact support and
          My requests, so its privacy line follows the support section, not a chat switch. */}
      <p
        className="type-caption border-t border-separator pt-3 text-muted"
        data-testid="help-support-privacy"
      >
        {tn("support.chat.privacy.zohoDesk")}
      </p>
    </div>
  );
}

/**
 * "Search help" at the top of the panel: the Help Centre's own search in a new tab, for the words
 * typed. Drawn only when a Help Centre is set (its search address is served).
 */
function SearchHelp({ searchUrl }: { searchUrl: string }) {
  const { t } = useI18n();
  const [query, setQuery] = useState("");
  const search = (value: string) => {
    const href = helpSearchHref(searchUrl, value);
    if (href) window.open(href, "_blank", "noopener,noreferrer");
  };
  return (
    <SearchField
      className="w-full"
      data-testid="help-search"
      name="help-search"
      value={query}
      onChange={setQuery}
      onSubmit={search}
    >
      <Label className="sr-only">{t("console.helpShell.search.label")}</Label>
      <SearchField.Group>
        <SearchField.SearchIcon />
        <SearchField.Input placeholder={t("console.helpShell.search.placeholder")} />
        <SearchField.ClearButton />
      </SearchField.Group>
    </SearchField>
  );
}

/**
 * The panel's foot: "Keyboard shortcuts" and "What's new" with the count of the release's highlights
 * this person has not seen yet (in words beside it, not a dot alone). Each closes the panel first.
 */
function HelpFoot({
  onShortcuts,
  onWhatsNew,
}: {
  onShortcuts: () => void;
  onWhatsNew: () => void;
}) {
  const { t } = useI18n();
  const { latest, count } = useConsoleWhatsNew();
  const cls =
    "type-small inline-flex min-h-11 items-center gap-2 rounded-control px-2 font-semibold hover:bg-surface-secondary focus-visible:outline-2 focus-visible:outline-focus sm:min-h-9";
  return (
    <nav
      aria-label={t("console.helpShell.foot.label")}
      className="flex flex-wrap items-center justify-between gap-2 border-t border-separator px-3 py-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]"
      data-testid="help-foot"
    >
      <button className={cls} data-testid="help-foot-shortcuts" type="button" onClick={onShortcuts}>
        <Keyboard aria-hidden className="size-4" />
        {t("console.helpShell.foot.shortcuts")}
      </button>
      {latest ? (
        <button
          className={cls}
          data-testid="help-foot-whats-new"
          type="button"
          onClick={onWhatsNew}
        >
          <Star aria-hidden className="size-4" />
          {t("console.helpShell.foot.whatsNew")}
          {count > 0 ? (
            <Chip color="accent" size="sm" variant="soft">
              <Chip.Label>{t("console.helpShell.foot.whatsNewCount", { count })}</Chip.Label>
            </Chip>
          ) : null}
        </button>
      ) : null}
    </nav>
  );
}
