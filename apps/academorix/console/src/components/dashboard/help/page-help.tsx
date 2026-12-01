import { ChevronDown } from "@gravity-ui/icons";
import { Accordion, Button, Drawer, Tabs } from "@heroui/react";
import { clsx } from "clsx";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { Key } from "react-aria-components";
import { Link, useLocation, useMatches } from "react-router";

import { useDeferredCatalog, useI18n } from "@/components/i18n/i18n";
import { scrollBehavior } from "@/functions/reduced-motion.function";

import { InlineHelp } from "#components/platform/inline-help";
import { useShellV2 } from "#components/platform/page-info/shell-v2";
import { useStories } from "#components/platform/story-host";
import { useOptionalAssistant } from "../assistant";
import { useOverlayPlacement } from "../drawer/sizes";
import { PageTipsBlock, useGetStartedTips } from "./page-tips";
import { pageUnderOverlays } from "./route-page-model";
import {
  faqKey,
  helpIdForPath,
  howToKey,
  overviewKey,
  PAGE_HELP,
  PAGE_HELP_TABS,
  pageTitleKey,
  RELATED_ROUTES,
  relatedKey,
  type PageHelpId,
  type PageHelpTab,
  type PageHelpTarget,
} from "./registry";
import { AiMark } from "@/components/platform/ai-mark";

/*
 * PageHelp — the ⓘ next to a page title opens a side drawer (inline end; a bottom sheet
 * below 900px) with Overview · How to · FAQ · Related, from the catalog keys the registry
 * names. One drawer for the console, owned by <PageHelpProvider> (mounted with the shell),
 * so a FieldHelp "Learn more" inside a route overlay can open it at the right section.
 * Without the provider (isolated renders) the button keeps its own drawer.
 */

interface PageHelpState {
  open(target: PageHelpTarget): void;
}

const Ctx = createContext<PageHelpState | null>(null);

/** Opens the page help drawer, or null outside <PageHelpProvider>. */
export function useOpenPageHelp(): ((target: PageHelpTarget) => void) | null {
  return useContext(Ctx)?.open ?? null;
}

function useHelpDrawerState() {
  const [isOpen, setOpen] = useState(false);
  // The last target stays while the drawer animates out.
  const [target, setTarget] = useState<(PageHelpTarget & { at: number }) | null>(null);
  const open = useCallback((t: PageHelpTarget) => {
    setTarget({ ...t, at: Date.now() });
    setOpen(true);
  }, []);
  return { isOpen, setOpen, target, open };
}

/**
 * `askAssistant={false}` hides the drawer's "Ask the assistant" footer. The settings window (a
 * modal) sets it: the assistant panel lives in the shell, outside the dialog's focus scope, so it
 * cannot open from inside the window (ACA-2373).
 */
export function PageHelpProvider({
  children,
  askAssistant = true,
}: {
  children: ReactNode;
  askAssistant?: boolean;
}) {
  const { isOpen, setOpen, target, open } = useHelpDrawerState();
  const value = useMemo(() => ({ open }), [open]);
  return (
    <Ctx.Provider value={value}>
      {children}
      {target ? (
        <PageHelpDrawer
          askAssistant={askAssistant}
          isOpen={isOpen}
          target={target}
          onOpenChange={setOpen}
        />
      ) : null}
    </Ctx.Provider>
  );
}

/**
 * The ⓘ button beside a page title. Its card's "Learn more" replays the section's story when it
 * has one (spec 053), and otherwise opens the page's help drawer.
 */
export function PageHelpButton({ page, className }: { page: PageHelpId; className?: string }) {
  const { t } = useI18n();
  const shared = useOpenPageHelp();
  const local = useHelpDrawerState();
  const stories = useStories();
  const { pathname } = useLocation();
  const story = stories?.enabled ? stories.storyFor(pathname) : null;
  const title = t.dynamic(pageTitleKey(page), page);
  // New shell: the page's "Get started" tips sit in this card (ui.md "Notices"), not on the page.
  const v2 = useShellV2();
  const pageTips = useGetStartedTips(page);
  const tips = v2 ? pageTips : null;
  // The help copy is its own chunk: the ⓘ appears once it has arrived.
  const ready = useDeferredCatalog("help");
  if (!ready) return null;
  return (
    <>
      <InlineHelp
        className={className}
        cue={tips?.fresh}
        cueLabel={tips?.title}
        extra={tips ? <PageTipsBlock tips={tips} /> : undefined}
        label={title}
        learnMore={{
          onPress: () =>
            story && stories
              ? stories.open(story, "info_button")
              : (shared ?? local.open)({ page }),
        }}
        testId="page-help-button"
        whatItIs={t.dynamic(overviewKey(page, 1), "") || undefined}
        onOpen={tips?.markSeen}
      />
      {!shared && local.target ? (
        <PageHelpDrawer isOpen={local.isOpen} target={local.target} onOpenChange={local.setOpen} />
      ) : null}
    </>
  );
}

/**
 * The page help for this route: the explicit id, else the one registered for the page. Under a
 * route-overlay drawer (`/teams/import`) that is still the page's (`/teams`), so its ⓘ and tips
 * stay put behind the drawer (T16).
 */
export function useRouteHelp(explicit?: PageHelpId): PageHelpId | undefined {
  const matches = useMatches();
  const page = pageUnderOverlays(
    matches.map((m) => m.pathname),
    helpIdForPath,
  );
  return explicit ?? page;
}

/** The ⓘ for the current page — `help` overrides the route's own. Renders nothing without one. */
export function RouteHelpButton({ help, className }: { help?: PageHelpId; className?: string }) {
  const id = useRouteHelp(help);
  return id ? <PageHelpButton className={className} page={id} /> : null;
}

/** A page title with its help button — for headers that render their own <h1>. */
export function TitleWithHelp({
  help,
  className,
  children,
}: {
  help?: PageHelpId;
  className?: string;
  children: ReactNode;
}) {
  const id = useRouteHelp(help);
  if (!id) return children;
  return (
    <div className={clsx("flex min-w-0 items-center gap-1 [&>h1]:min-w-0", className)}>
      {children}
      <PageHelpButton page={id} />
    </div>
  );
}

// --- the drawer ----------------------------------------------------------------------------

function PageHelpDrawer({
  target,
  isOpen,
  onOpenChange,
  askAssistant = true,
}: {
  target: PageHelpTarget & { at: number };
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  askAssistant?: boolean;
}) {
  const { t } = useI18n();
  const placement = useOverlayPlacement();
  const side = placement !== "bottom";
  const assistant = useOptionalAssistant();
  const canAsk = askAssistant && assistant !== null;
  const spec = PAGE_HELP[target.page];
  const title = t.dynamic(pageTitleKey(target.page), target.page);
  const headingId = `page-help-${target.page}`;
  const helpReady = useDeferredCatalog("help");

  const initialExpanded = () =>
    new Set<Key>(target.tab === "faq" && target.item ? [target.item] : []);
  const [tab, setTab] = useState<PageHelpTab>(target.tab ?? "overview");
  const [expanded, setExpanded] = useState<Set<Key>>(initialExpanded);
  const bodyRef = useRef<HTMLDivElement>(null);

  // A new request (button or "Learn more") picks its tab and item — reset during render.
  const [seen, setSeen] = useState(target.at);
  if (seen !== target.at) {
    setSeen(target.at);
    setTab(target.tab ?? "overview");
    setExpanded(initialExpanded());
  }

  // Bring the requested step / question into view once the panel has rendered.
  useEffect(() => {
    if (!isOpen || !target.item) return;
    const id = window.setTimeout(() => {
      bodyRef.current
        ?.querySelector<HTMLElement>(`[data-help-item="${target.item}"]`)
        ?.scrollIntoView({ block: "center", behavior: scrollBehavior() });
    }, 250);
    return () => window.clearTimeout(id);
    // `at` re-runs it for a repeated request to the same item.
    // oxlint-disable-next-line react/exhaustive-deps
  }, [isOpen, target.at, target.item]);

  const close = () => onOpenChange(false);
  if (!helpReady) return null;

  return (
    <Drawer.Backdrop isOpen={isOpen} variant="transparent" onOpenChange={onOpenChange}>
      {/* Size the dialog, not the content: .drawer__content is the fixed full-viewport
          positioner (inset: 0), so a max-width there pins it to the left edge in LTR. Its
          placement is aligned with justify-content flex-start/end, which flips under
          dir="rtl" — so pin the physical side (placement is physical: physicalSide). */}
      <Drawer.Content
        className={clsx(
          placement === "left" && "ltr:justify-start rtl:justify-end",
          placement === "right" && "ltr:justify-end rtl:justify-start",
        )}
        placement={placement}
      >
        <Drawer.Dialog
          aria-labelledby={headingId}
          className={clsx(
            "flex flex-col",
            side ? "h-full w-[440px] max-w-[calc(100vw-2rem)]" : "max-h-[85dvh]",
          )}
        >
          {side ? null : <Drawer.Handle />}
          <Drawer.CloseTrigger aria-label={t("help.page.close")} />
          <Drawer.Header className="pt-[max(1rem,env(safe-area-inset-top))]">
            <p className="type-label text-muted">{t("help.page.eyebrow")}</p>
            <Drawer.Heading className="type-h3" id={headingId}>
              {title}
            </Drawer.Heading>
          </Drawer.Header>
          <Drawer.Body className="min-h-0 flex-1 overflow-y-auto">
            <div ref={bodyRef}>
              <Tabs
                selectedKey={tab}
                variant="secondary"
                onSelectionChange={(k) => setTab(String(k) as PageHelpTab)}
              >
                <Tabs.ListContainer>
                  <Tabs.List aria-label={t("help.page.sections")}>
                    {PAGE_HELP_TABS.map((id) => (
                      <Tabs.Tab key={id} id={id}>
                        {t.dynamic(`help.page.tab.${id}`, id)}
                        <Tabs.Indicator />
                      </Tabs.Tab>
                    ))}
                  </Tabs.List>
                </Tabs.ListContainer>

                <Tabs.Panel className="space-y-3 pt-4" id="overview">
                  {Array.from({ length: spec.overview }, (_, i) => (
                    <p key={i} className="type-small leading-relaxed">
                      {t.dynamic(overviewKey(target.page, i + 1), "")}
                    </p>
                  ))}
                </Tabs.Panel>

                <Tabs.Panel className="pt-4" id="howTo">
                  <ol className="space-y-3">
                    {spec.howTo.map((step, i) => (
                      <li
                        key={step}
                        className={clsx(
                          "flex gap-3 rounded-surface p-2",
                          target.tab === "howTo" && target.item === step && "bg-accent-soft",
                        )}
                        data-help-item={step}
                      >
                        <span
                          aria-hidden
                          className="type-data flex size-6 shrink-0 items-center justify-center rounded-full bg-surface-secondary type-caption font-semibold"
                        >
                          {i + 1}
                        </span>
                        <span className="type-small leading-relaxed">
                          {t.dynamic(howToKey(target.page, step), "")}
                        </span>
                      </li>
                    ))}
                  </ol>
                </Tabs.Panel>

                <Tabs.Panel className="pt-2" id="faq">
                  <Accordion
                    allowsMultipleExpanded
                    expandedKeys={expanded}
                    onExpandedChange={setExpanded}
                  >
                    {spec.faq.map((id) => (
                      <Accordion.Item key={id} id={id}>
                        <Accordion.Heading>
                          <Accordion.Trigger className="text-start">
                            <span data-help-item={id}>
                              {t.dynamic(faqKey(target.page, id, "q"), "")}
                            </span>
                            <Accordion.Indicator>
                              <ChevronDown />
                            </Accordion.Indicator>
                          </Accordion.Trigger>
                        </Accordion.Heading>
                        <Accordion.Panel>
                          <Accordion.Body className="type-small leading-relaxed text-muted">
                            {t.dynamic(faqKey(target.page, id, "a"), "")}
                          </Accordion.Body>
                        </Accordion.Panel>
                      </Accordion.Item>
                    ))}
                  </Accordion>
                </Tabs.Panel>

                <Tabs.Panel className="pt-4" id="related">
                  <ul className="space-y-2">
                    {spec.related.map((id) => (
                      <li key={id}>
                        <Link
                          className="block rounded-control border border-separator px-3 py-2.5 hover:bg-surface-row-hover focus-visible:outline-2 focus-visible:outline-focus"
                          to={RELATED_ROUTES[id]}
                          onClick={close}
                        >
                          <span className="block type-small font-medium text-link">
                            {t.dynamic(relatedKey(id, "label"), id)}
                          </span>
                          <span className="type-small block text-muted">
                            {t.dynamic(relatedKey(id, "desc"), "")}
                          </span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                </Tabs.Panel>
              </Tabs>
            </div>
          </Drawer.Body>
          {canAsk && assistant ? (
            <Drawer.Footer className="pb-[max(1rem,env(safe-area-inset-bottom))]">
              <Button
                className="w-full"
                variant="secondary"
                onPress={() => {
                  close();
                  assistant.open({ prompt: t("help.page.askAssistantPrompt", { page: title }) });
                }}
              >
                <AiMark size={16} />
                {t("help.page.askAssistant")}
              </Button>
            </Drawer.Footer>
          ) : null}
        </Drawer.Dialog>
      </Drawer.Content>
    </Drawer.Backdrop>
  );
}
