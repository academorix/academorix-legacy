import type { SiteEditorV2View } from "@academorix/api";
import { useSitePreview } from "@academorix/api/react";
import {
  SITE_LIMITS,
  SITE_V2_LIMITS,
  siteChanges,
  type SiteDocumentV2,
  type SiteFormKind,
  type SiteLocale,
  type SiteSectionKindV2,
} from "@academorix/domain";
import { ChevronRight, Layers, Megaphone } from "@gravity-ui/icons";
import { Button, Tabs } from "@heroui/react";
import { clsx } from "clsx";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentType,
  type ReactNode,
} from "react";
import { useNavigate } from "react-router";

import { useMediaQuery } from "@/components/dashboard/crud/use-media-query";
import { OverlaySheet } from "@/components/dashboard/drawer";
import { useShellChrome } from "@/components/dashboard/layout/shell-layout";
import {
  AiMark,
  EmptyState,
  errorSentence,
  Notice,
  notify,
  useShortcut,
} from "@/components/platform";
import { Pressable } from "@/components/platform/pressable";
import { useT } from "@/lib/i18n";

import { setAssistantDock, useAssistantDock } from "./assistant-dock";
import { AssistantSectionMarker, AssistantSectionNotice } from "./assistant-notices";
import { AssistantSync, EditorAssistant } from "./assistant-panel";
import { CoeditPeersProvider } from "./coedit-context";
import { DesignTab, useDesignTemplate } from "./design-tab";
import { EditorDrawer, EditorTabs } from "./editor-bits";
import { DockedPanel, useElementWidth, useEscapeClears, usePanel } from "./editor-panels";
import {
  bothFit,
  DOCK_MIN_VIEWPORT,
  maxFor,
  shownPanels,
  type PanelSide,
} from "./editor-panels-model";
import type { SectionFilter } from "./editor-filter";
import { EditorToolbar, PanelHead } from "./editor-toolbar";
import { LinkPagesProvider, type LinkPage } from "./fields";
import { DraftDocContext, SectionStatus } from "./panel-bits";
import {
  ScheduleNotices,
  SchedulePublishDialog,
  ScheduleTopBarItems,
} from "./editor-extras-schedule";
import { OpenFormsSettings } from "./editor-form";
import { FormsSettingsDrawer } from "./forms-settings";
import { AnnouncementForm, withoutGoneOffer } from "./announcement-form";
import { FooterForm, HeaderForm, PageForm } from "./frame-forms";
import { WebsiteHistory } from "./history";
import { PagesTab, type PageAction, type Selection } from "./pages-tab";
import { PreviewFrame } from "./preview-frame";
import { useGoingBack } from "./going-back";
import { PoliciesDrawer } from "./policies-drawer";
import { inCatalogueOrder } from "./languages.ts";
import { PublishDialog } from "./publish-dialog";
import type { MissingPlace } from "./publish-model.ts";
import { PublishResultNotice } from "./publish-result";
import { SectionForm } from "./section-forms";
import { SectionLibrary } from "./section-library";
import { ActionsMenu, type SectionAction } from "./section-list";
import { SettingsDrawer } from "./settings-drawer";
import type { WebsiteEditorSlots } from "./slot-types";
import { WordsDrawer } from "./words-drawer";
import { WebsiteStart } from "./start";
import { SaveWords, StandingChip, TopBar } from "./top-bar";
import { useSharedWebsiteDraft } from "./use-shared-website-draft";
import { useWebsiteDraft, type WebsiteDraft } from "./use-website-draft";
import {
  addPage,
  addSection,
  changeCount,
  duplicateSection,
  findSection,
  moveSectionBy,
  moveSectionTo,
  movePage,
  removePage,
  removeSection,
  sectionActions,
  setSectionHidden,
  updatePage,
  updateSection,
  type Device,
  type PreviewMissing,
  type PreviewSurface,
} from "./website-model";

/*
 * The Website editor (canvas EditorMain, EditorLibrary, EditorCoedit; plan sites-builder-2026-11-12
 * §3; ui.md §5d): a focus modal over the console (the screen less 12 px, the console dimmed and
 * blurred behind it), one draft with local undo / redo and autosave, one top bar, and three
 * columns: the Pages, Design and Brand tabs (300 px), the live preview with its own bar (what to
 * preview, width, language), and the settings of the selection (340 px). One Publish. Owners and
 * admins (`site.content.edit`); the server re-checks everything it is sent. Below 1024 px the
 * settings open as a drawer; at phone width the editor is a read-only preview with Publish.
 */

export interface WebsiteEditorProps {
  view: SiteEditorV2View;
  academyName: string;
  /** The academy site's origin for the preview (null: this console has none configured). */
  siteOrigin: string | null;
  /** Why there is no origin (which preview setting is missing); null when there is one. */
  previewMissing?: PreviewMissing | null;
  slots: WebsiteEditorSlots;
  /** Someone else saved first: reload the latest copy. */
  onConflict: () => void;
  /** The classic site is back (Settings), or the draft was replaced on the server: reload. */
  onReverted: () => void;
  /**
   * The shared live draft closed (permission or `sites.coedit` gone): re-read the flags and load
   * the editor again, in 3a's mode when co-editing is off. Defaults to `onConflict`.
   */
  onClosed?: () => void;
  /** Shown above the editor (the conflict notice). */
  banner?: ReactNode;
  /**
   * Edit the shared live draft with the other members (`sites.coedit`, plan §18) instead of the
   * autosave. Read once at mount (the route keys the editor on it).
   */
  coedit?: boolean;
}

const MOD_Z = { mod: true, key: "Z", whileTyping: true } as const;
const MOD_SHIFT_Z = { mod: true, shift: true, key: "Z", whileTyping: true } as const;

/** The page colour at 55 % with a 6 px blur behind the editor (ui.md "Overlays"). */
const SCRIM = "website-editor-scrim";

export function WebsiteEditor(props: WebsiteEditorProps) {
  return props.coedit ? <SharedWebsiteEditor {...props} /> : <LocalWebsiteEditor {...props} />;
}

/** 3a: one member's draft, autosaved with the version guard (`sites.coedit` off). */
function LocalWebsiteEditor(props: WebsiteEditorProps) {
  const draft = useWebsiteDraft(props.view, props.onConflict);
  return <EditorBody {...props} draft={draft} />;
}

/** 3b: the shared live draft; a publish that races a snapshot says so instead of reloading. */
function SharedWebsiteEditor(props: WebsiteEditorProps) {
  const t = useT();
  const draft = useSharedWebsiteDraft(props.view);
  // An update the server refused dropped this copy and rejoined with a fresh one: say so once.
  const { lostChange, ackLostChange } = draft;
  useEffect(() => {
    if (!lostChange) return;
    notify.warning(t("console.website.coedit.lostChange"));
    ackLostChange();
  }, [lostChange, ackLostChange, t]);
  return (
    <CoeditPeersProvider value={draft.peers}>
      <EditorBody
        {...props}
        draft={draft}
        onClosed={props.onClosed ?? props.onConflict}
        onConflict={() => notify.warning(t("console.website.coedit.publishRaced"))}
      />
    </CoeditPeersProvider>
  );
}

/** A section row's markers: the Assistant's "AI draft" tag, then who else is editing it. */
function useRowMarker(
  Marker: ComponentType<{ sectionId: string }> | undefined,
): ComponentType<{ sectionId: string }> {
  return useMemo(
    () =>
      function RowMarker({ sectionId }: { sectionId: string }) {
        return (
          <>
            <AssistantSectionMarker sectionId={sectionId} />
            {Marker ? <Marker sectionId={sectionId} /> : null}
          </>
        );
      },
    [Marker],
  );
}

function EditorBody({
  view,
  academyName,
  siteOrigin,
  previewMissing,
  slots,
  onConflict,
  onReverted,
  banner,
  draft,
  onClosed,
}: WebsiteEditorProps & { draft: WebsiteDraft; onClosed?: () => void }) {
  const t = useT();
  const navigate = useNavigate();
  useShellChrome("canvas", true);
  const { doc, edit } = draft;
  const idTag = draft.shared?.idTag;
  const phone = useMediaQuery("(max-width: 639px)");
  // Docked panels need room for the canvas (640 px) beside a panel; narrower, they are sheets.
  const docked = useMediaQuery(`(min-width: ${DOCK_MIN_VIEWPORT}px)`);

  const [langChoice, setLang] = useState<SiteLocale>(doc.defaultLocale);
  const lang = doc.locales.includes(langChoice) ? langChoice : doc.defaultLocale;
  const lp = { lang, defaultLocale: doc.defaultLocale };
  const [pageChoice, setPageId] = useState<string>(doc.pages[0]?.id ?? "");
  const page = doc.pages.find((p) => p.id === pageChoice) ?? doc.pages[0] ?? null;
  const [selection, setSelection] = useState<Selection>(null);
  const [tab, setTab] = useState<"pages" | "design" | "brand">("pages");
  const [surface, setSurface] = useState<PreviewSurface>("website");
  const [device, setDevice] = useState<Device>("desktop");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [publishOpen, setPublishOpen] = useState(false);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [startOpen, setStartOpen] = useState(false);
  const [formsOpen, setFormsOpen] = useState(false);
  const [wordsOpen, setWordsOpen] = useState(false);
  const [policiesOpen, setPoliciesOpen] = useState(false);
  const openForms = useCallback(() => setFormsOpen(true), []);

  // The work-surface layout (owner rule of 16 Nov, W4 to W7, W10): the pages and sections list is
  // a secondary sidebar docked at the start, the settings of the selection an aside docked at the
  // end; both push the canvas, each closes fully with its toggle and is remembered. Below 1000 px
  // (phones and narrow tablets) they are bottom sheets and the canvas is the whole screen.
  const [filters, setFilters] = useState<Set<SectionFilter>>(() => new Set());
  const startP = usePanel("start", true);
  const endP = usePanel("end", false);
  const rowRef = useRef<HTMLDivElement>(null);
  const rowWidth = useElementWidth(rowRef);
  const [lastOpened, setLastOpened] = useState<PanelSide>("start");
  const shown = shownPanels({
    row: rowWidth,
    startOpen: startP.open,
    endOpen: endP.open,
    startWidth: startP.width,
    endWidth: endP.width,
    last: lastOpened,
  });
  const [startSheet, setStartSheet] = useState(false);
  const [endSheet, setEndSheet] = useState(false);
  const [asideTab, setAsideTab] = useState<"details" | "assistant" | "history">("details");
  const startShown = docked ? shown.start : startSheet;
  const endShown = docked ? shown.end : endSheet;
  const openPanel = (side: PanelSide) => {
    const me = side === "start" ? startP : endP;
    const other = side === "start" ? endP : startP;
    me.setOpen(true);
    setLastOpened(side);
    // Both do not fit beside a canvas of 640 px: the other one closes.
    if (rowWidth && !bothFit(rowWidth, startP.width, endP.width)) other.setOpen(false);
  };
  const openStart = () => {
    if (docked) openPanel("start");
    else {
      setEndSheet(false);
      setStartSheet(true);
    }
  };
  const openEnd = () => {
    if (docked) openPanel("end");
    else {
      setStartSheet(false);
      setEndSheet(true);
    }
  };
  const toggleStart = () =>
    startShown ? (docked ? startP.setOpen(false) : setStartSheet(false)) : openStart();
  const toggleEnd = () =>
    endShown ? (docked ? endP.setOpen(false) : setEndSheet(false)) : openEnd();
  const startMax = maxFor("start", rowWidth, shown.end ? endP.width : 0);
  const endMax = maxFor("end", rowWidth, shown.start ? startP.width : 0);

  // Selecting something opens its settings in the aside (Details); Escape clears it (W7).
  useEffect(() => {
    if (!selection) return;
    setAsideTab("details");
    openEnd();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only a new selection opens the aside
  }, [selection]);
  useEscapeClears(selection !== null, () => setSelection(null));

  // The Assistant is a tab of the aside: anything may ask for it (a notice, the panel's own close).
  const dockState = useAssistantDock();
  const seen = useRef({ open: dockState.openRequests, close: dockState.closeRequests });
  useEffect(() => {
    if (dockState.openRequests !== seen.current.open) {
      seen.current.open = dockState.openRequests;
      setAsideTab("assistant");
      openEnd();
    }
    if (dockState.closeRequests !== seen.current.close) {
      seen.current.close = dockState.closeRequests;
      setAsideTab("details");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- answers the request counters only
  }, [dockState.openRequests, dockState.closeRequests]);
  const assistantShowing = endShown && asideTab === "assistant";
  useEffect(() => {
    setAssistantDock({ open: assistantShowing });
    return () => setAssistantDock({ open: false });
  }, [assistantShowing]);
  const preview = useSitePreview(!!siteOrigin);
  const RowMarker = useRowMarker(slots.SectionMarker);
  const siteHost = siteOrigin ? new URL(siteOrigin).host : null;
  const template = useDesignTemplate(view.template, doc, lang);
  // Take offline / Back to the classic site from the Publish menu (canvas EditorStepUp).
  const going = useGoingBack({
    view,
    siteHost,
    onReverted,
    onBeforeRevert: draft.pauseSaves,
  });

  useShortcut(MOD_Z, draft.undo, !phone && draft.canUndo);
  useShortcut(MOD_SHIFT_Z, draft.redo, !phone && draft.canRedo);

  const changes = useMemo(() => siteChanges(view.published, doc), [view.published, doc]);
  const standing = {
    notLive: !view.published,
    // Turning the redesigned renderer on is a change of its own.
    changes: changeCount(changes) + (view.published && view.renderer !== "v2" ? 1 : 0),
  };
  // Offered whenever everything is saved: a brand staged in the Brand tab is published here too,
  // even when the site itself has nothing new (the dialog says so).
  const canPublish = draft.status.kind === "saved" && draft.version > 0;
  // The shared live draft is not connected: editing pauses until it is (ui.md §5d).
  const paused =
    draft.status.kind === "reconnecting" ||
    draft.status.kind === "closed" ||
    draft.status.kind === "connecting";

  const selectedSection = selection?.type === "section" ? findSection(doc, selection.id) : null;
  const selectedSectionId = selectedSection?.section.id ?? null;

  // The shared live draft: the others see which section this member is on (the id only, §18.7).
  const setFocus = draft.shared?.setFocus;
  useEffect(() => setFocus?.(selectedSectionId), [setFocus, selectedSectionId]);

  const sectionName = (id: string) => {
    const at = findSection(doc, id);
    return at ? t.dynamic(`console.website.kind.${at.section.kind}`, at.section.kind) : id;
  };

  /** Do it, and offer Undo in the toast (ui.md "Reversible with Undo"). */
  const withUndo = (message: string, f: (d: SiteDocumentV2) => SiteDocumentV2) => {
    edit(f);
    notify.info(message, { action: { label: t("console.website.undo"), onPress: draft.undo } });
  };

  const onSectionAction = (id: string, a: SectionAction) => {
    switch (a) {
      case "up":
      case "down":
        edit((d) => moveSectionBy(d, id, a === "up" ? -1 : 1));
        return;
      case "duplicate": {
        // From the latest draft, not the last render's (a member's edit may have landed since).
        const r = duplicateSection(
          draft.latest(),
          id,
          SITE_LIMITS.sectionsPerPage,
          idTag,
          draft.shared?.takenIds(),
        );
        if (!r) notify.warning(t("console.website.library.full"));
        else {
          edit(() => r.doc);
          setSelection({ type: "section", id: r.id });
        }
        return;
      }
      case "hide":
      case "show":
        edit((d) => setSectionHidden(d, id, a === "hide"));
        return;
      case "remove":
        if (selection?.type === "section" && selection.id === id) setSelection(null);
        withUndo(t("console.website.removed", { name: sectionName(id) }), (d) =>
          removeSection(d, id),
        );
        return;
    }
  };

  const onPageAction = (id: string, a: PageAction) => {
    const p = doc.pages.find((x) => x.id === id);
    if (!p) return;
    const name = p.title[lang] || p.path;
    switch (a) {
      case "rename":
        setPageId(id);
        setSelection({ type: "page", id });
        return;
      case "up":
      case "down":
        edit((d) => movePage(d, id, a === "up" ? -1 : 1));
        return;
      case "hide":
      case "show":
        edit((d) => updatePage(d, id, { hidden: a === "hide" }));
        return;
      case "remove":
        if (page?.id === id) setPageId(doc.pages.find((x) => x.id !== id)?.id ?? "");
        if (selection?.type === "page" && selection.id === id) setSelection(null);
        withUndo(t("console.website.removed", { name }), (d) => removePage(d, id));
        return;
    }
  };

  const onAddPage = () => {
    const r = addPage(draft.latest(), SITE_LIMITS.pages, idTag, draft.shared?.takenIds());
    if (!r) return;
    edit(() => r.doc);
    setPageId(r.pageId);
    setSelection({ type: "page", id: r.pageId });
  };

  const onAddSection = (kind: SiteSectionKindV2, variant?: SiteFormKind) => {
    if (!page) return;
    const after = selectedSection?.page.id === page.id ? selectedSection.section.id : null;
    const r = addSection(
      draft.latest(),
      page.id,
      kind,
      after,
      SITE_LIMITS.sectionsPerPage,
      idTag,
      draft.shared?.takenIds(),
      variant,
    );
    if (!r) return;
    edit(() => r.doc);
    setSelection({ type: "section", id: r.id });
  };

  const onReorder = useCallback(
    (id: string, overId: string) =>
      edit((d) => {
        const over = findSection(d, overId);
        return over ? moveSectionTo(d, id, over.index) : d;
      }),
    [edit],
  );

  // A section chosen in the preview (or named by a notice): open its page's list and its settings.
  const onPreviewSelect = useCallback(
    (id: string) => {
      const at = findSection(doc, id);
      if (!at) return;
      setTab("pages");
      setPageId(at.page.id);
      setSelection({ type: "section", id });
    },
    [doc],
  );

  /** Where a refused publish says to go: a section, a page, or a part of the site's frame. */
  const onGoToPlace = useCallback(
    (place: MissingPlace) => {
      if (place.type === "section") return onPreviewSelect(place.sectionId);
      setTab("pages");
      if (place.type === "page") {
        setPageId(place.pageId);
        setSelection({ type: "page", id: place.pageId });
      } else if (place.part === "seo") setSettingsOpen(true);
      else setSelection({ type: "frame", part: place.part });
    },
    [onPreviewSelect],
  );

  /** The academy confirms the Beta languages the server named (`betaConfirmed`, never public). */
  const confirmBeta = useCallback(
    (locales: SiteLocale[]) =>
      edit((d) => ({
        ...d,
        betaConfirmed: inCatalogueOrder([...new Set([...(d.betaConfirmed ?? []), ...locales])]),
      })),
    [edit],
  );

  const goBack = () => {
    // Back where the person came from; a link opened straight here goes to Settings → Website.
    const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0;
    if (idx > 0) void navigate(-1);
    else void navigate("/settings/website");
  };

  // "Opens": the site's own pages, then the built-in ones its sections make (canvas EditorMain).
  const linkPages = useMemo<LinkPage[]>(() => {
    const own = doc.pages
      .filter((p) => !p.hidden)
      .map((p) => ({ path: p.path, name: p.title[lang] || p.title[doc.defaultLocale] || p.path }));
    const has = (kind: SiteSectionKindV2) =>
      doc.pages.some((p) => p.sections.some((x) => x.kind === kind));
    const built: LinkPage[] = (
      [
        ["/trial", "trials"],
        ["/register", "programmes"],
        ["/news", "news"],
      ] as const
    )
      .filter(([path, kind]) => has(kind) && !own.some((p) => p.path === path))
      .map(([path]) => ({
        path,
        name: t.dynamic(`console.website.link.page${path.replace("/", ".")}`, path),
      }));
    return [...own, ...built];
  }, [doc, lang, t]);

  const draftContext = useMemo(
    () => ({ doc, brandedApp: view.brandedApp ?? null }),
    [doc, view.brandedApp],
  );
  const endPanel = (
    <OpenFormsSettings.Provider value={openForms}>
      <LinkPagesProvider value={linkPages}>
        <DraftDocContext.Provider value={draftContext}>
          <EndPanel
            canShowFees={view.canShowFees}
            doc={doc}
            edit={edit}
            lang={lang}
            selection={selection}
            slots={slots}
            onSectionAction={onSectionAction}
            onSelect={setSelection}
          />
        </DraftDocContext.Provider>
      </LinkPagesProvider>
    </OpenFormsSettings.Provider>
  );
  const Surface = surface === "website" ? null : slots.surfaces?.[surface];
  const Provider = slots.Provider ?? PassThrough;
  const pageName = page ? page.title[lang] || page.title[doc.defaultLocale] || page.path : "";
  const address =
    siteHost && page ? publicAddress(siteHost, lang, doc.defaultLocale, page.path) : null;

  const preview_ = (
    <PreviewFrame
      address={address}
      bare
      compact={phone}
      defaultLocale={doc.defaultLocale}
      device={phone ? "desktop" : device}
      lang={lang}
      missing={previewMissing ?? null}
      origin={siteOrigin}
      pageName={pageName}
      path={page?.path ?? "/"}
      preview={preview}
      savedVersion={draft.version}
      selectedSectionId={selectedSectionId}
      onSelect={onPreviewSelect}
    />
  );

  const goingProps = {
    canOffline: going.canOffline,
    canClassic: going.canClassic,
    onOffline: () => going.start("offline"),
    onClassic: () => going.start("classic"),
  };

  const topBar = (
    <TopBar
      Crest={slots.Crest}
      Presence={slots.Presence}
      academyName={academyName}
      canPublish={canPublish}
      canRedo={draft.canRedo}
      canUndo={draft.canUndo}
      compact={phone}
      going={goingProps}
      pageName={pageName}
      save={draft.status}
      schedule={<ScheduleTopBarItems />}
      standing={standing}
      surface={surface}
      onClose={goBack}
      onPublish={() => setPublishOpen(true)}
      onRedo={draft.redo}
      onRetry={draft.retry}
      onSettings={() => setSettingsOpen(true)}
      onSurface={setSurface}
      onUndo={draft.undo}
    />
  );

  const pageLabel = (p: (typeof doc.pages)[number]) =>
    p.title[lang] || p.title[doc.defaultLocale] || p.path;
  const toolbar = (
    <EditorToolbar
      compact={phone}
      device={device}
      endShown={endShown}
      filters={filters}
      lang={lang}
      locales={doc.locales}
      more={[
        {
          id: "history",
          label: t("console.website.history.title"),
          onAction: () => {
            setAsideTab("history");
            openEnd();
          },
        },
        {
          id: "words",
          label: t("console.website.words.title"),
          onAction: () => setWordsOpen(true),
        },
        {
          id: "policies",
          label: t("console.website.policies.title"),
          onAction: () => setPoliciesOpen(true),
        },
      ]}
      pageId={page?.id ?? ""}
      pageName={pageLabel}
      pages={doc.pages}
      publish={
        phone ? undefined : { canPublish, going: goingProps, onPublish: () => setPublishOpen(true) }
      }
      startShown={startShown}
      surface={surface}
      onDevice={setDevice}
      onFilters={setFilters}
      onLang={setLang}
      onPickPage={(id) => {
        setPageId(id);
        setSelection(null);
      }}
      onToggleEnd={toggleEnd}
      onToggleStart={toggleStart}
    />
  );

  const notices = (
    <>
      {banner}
      <StatusNotices draft={draft} onReload={onClosed} />
      <ScheduleNotices version={draft.version} onConflict={onConflict} />
      <PublishResultNotice
        onGoToPlace={onGoToPlace}
        onGoToSection={onPreviewSelect}
        onOpenPolicies={() => setPoliciesOpen(true)}
        onOpenSettings={() => setSettingsOpen(true)}
      />
    </>
  );

  // The secondary sidebar: the pages and sections (the list twin of the canvas), then Design and
  // Brand. Its head carries the counts (W2: no counts in a page header).
  const sectionTotal = doc.pages.reduce((n, p) => n + p.sections.length, 0);
  const startCount = t.dynamic(
    "console.website.start.count",
    "{pages, plural, one {# page} other {# pages}} · {sections, plural, one {# section} other {# sections}}",
    { pages: doc.pages.length, sections: sectionTotal },
  );
  const startPanel = (headed: boolean) => (
    <>
      {headed ? (
        <PanelHead
          count={startCount}
          title={t.dynamic("console.website.start.head", "Pages and sections")}
        />
      ) : null}
      <div className={clsx("flex min-h-0 flex-1 flex-col", paused && "opacity-50")} inert={paused}>
        <EditorTabs
          ariaLabel={t("console.website.panel.start")}
          tabs={[
            { id: "pages", label: t("console.website.tab.pages") },
            { id: "design", label: t("console.website.tab.design") },
            { id: "brand", label: t("console.website.tab.brand") },
          ]}
          value={tab}
          onChange={setTab}
        >
          <Tabs.Panel className="min-h-0 flex-1 overflow-y-auto p-4" id="pages">
            {page ? (
              <div className="flex flex-col gap-3">
                <PagesTab
                  Marker={RowMarker}
                  aiSections={dockState.aiSections}
                  doc={doc}
                  filters={filters}
                  lang={lang}
                  pageId={page.id}
                  selection={selection}
                  onAddPage={onAddPage}
                  onAddSection={() => setLibraryOpen(true)}
                  onClearFilters={() => setFilters(new Set())}
                  onOpenPage={(id) => {
                    setPageId(id);
                    setSelection(null);
                  }}
                  onPageAction={onPageAction}
                  onReorder={onReorder}
                  onSectionAction={onSectionAction}
                  onSelect={setSelection}
                />
                <AssistantSectionNotice doc={doc} sectionId={selectedSectionId} />
              </div>
            ) : null}
          </Tabs.Panel>
          <Tabs.Panel className="min-h-0 flex-1 overflow-y-auto p-4" id="design">
            <DesignTab
              design={doc.design}
              template={template}
              onChange={(design) => edit((d) => ({ ...d, design }))}
              onChangeTemplate={() => setStartOpen(true)}
            />
          </Tabs.Panel>
          <Tabs.Panel className="min-h-0 flex-1 overflow-y-auto p-4" id="brand">
            {slots.BrandTab ? (
              <slots.BrandTab lang={lang} />
            ) : (
              <EmptyState
                className="py-6"
                pictogram="symbol"
                title={t("console.website.brand.soon")}
              />
            )}
          </Tabs.Panel>
        </EditorTabs>
      </div>
    </>
  );

  // The aside: Details (the selection's settings), the Assistant and the History as tabs.
  const asidePanel = (
    <EditorTabs
      ariaLabel={t("console.website.panel.end")}
      tabs={[
        { id: "details", label: t.dynamic("console.website.aside.details", "Details") },
        {
          id: "assistant",
          label: (
            <span className="inline-flex items-center gap-1.5">
              <AiMark size={14} />
              {t("console.website.assistant.title")}
            </span>
          ),
        },
        { id: "history", label: t("console.website.history.open") },
      ]}
      value={asideTab}
      onChange={setAsideTab}
    >
      <Tabs.Panel
        className={clsx("flex min-h-0 flex-1 flex-col", paused && "opacity-50")}
        id="details"
      >
        <div className="flex min-h-0 flex-1 flex-col" inert={paused}>
          {endPanel}
        </div>
      </Tabs.Panel>
      <Tabs.Panel className="flex min-h-0 flex-1 flex-col" id="assistant">
        <EditorAssistant
          doc={doc}
          edit={edit}
          lang={lang}
          page={page}
          selectedSectionId={selectedSectionId}
          onSelect={onPreviewSelect}
        />
      </Tabs.Panel>
      <Tabs.Panel className="flex min-h-0 flex-1 flex-col" id="history">
        <WebsiteHistory
          beforeRestore={draft.pauseSaves}
          open
          onClose={() => setAsideTab("details")}
          onRestored={onReverted}
        />
      </Tabs.Panel>
    </EditorTabs>
  );

  const canvas = (
    <section
      aria-label={t("console.website.panel.preview")}
      className="flex min-h-0 min-w-0 flex-1 flex-col bg-surface-secondary"
      data-testid="website-canvas"
    >
      {toolbar}
      <div className={clsx("flex min-h-0 flex-1 flex-col", surface !== "website" && "p-4")}>
        {surface === "website" ? (
          preview_
        ) : Surface ? (
          <Surface lang={lang} />
        ) : (
          <EmptyState
            pictogram="report"
            title={t("console.website.surface.soon")}
            why={t("console.website.surface.soonWhy")}
          />
        )}
      </div>
    </section>
  );

  return (
    <Provider selectedSectionId={selectedSectionId}>
      <div className={SCRIM} data-testid="website-editor">
        <title>{t("console.website.docTitle", { academy: academyName })}</title>
        <div
          aria-label={t("console.website.frameLabel", { academy: academyName })}
          aria-modal="true"
          className={clsx(
            "absolute flex flex-col overflow-hidden bg-background",
            phone ? "inset-0" : "inset-3 rounded-surface shadow-overlay ring-1 ring-border",
          )}
          role="dialog"
        >
          {topBar}
          {notices}
          {phone ? (
            <div className="flex flex-wrap items-center gap-2 border-b border-separator px-3 py-1.5">
              {slots.Presence ? <slots.Presence /> : null}
              <StandingChip standing={standing} />
              <SaveWords save={draft.status} onRetry={draft.retry} />
            </div>
          ) : null}
          <AssistantSync doc={doc} />
          {/* One row: the sidebar, the canvas, the aside. Logical order, so the panels swap sides
              in a right-to-left language while the preview inside the canvas never mirrors. */}
          <div ref={rowRef} className="flex min-h-0 flex-1">
            {docked ? (
              <DockedPanel
                label={t("console.website.panel.start")}
                max={startMax}
                open={shown.start}
                resizeLabel={t.dynamic("console.website.resize.start", "Resize the pages panel")}
                side="start"
                width={startP.width}
                onWidth={startP.setWidth}
              >
                {startPanel(true)}
              </DockedPanel>
            ) : null}
            {canvas}
            {docked ? (
              <DockedPanel
                label={t("console.website.panel.end")}
                max={endMax}
                open={shown.end}
                resizeLabel={t.dynamic("console.website.resize.end", "Resize the settings panel")}
                side="end"
                width={endP.width}
                onWidth={endP.setWidth}
              >
                {asidePanel}
              </DockedPanel>
            ) : null}
          </div>
        </div>

        {/* Phones and narrow tablets: the list and the settings are bottom sheets (W10). */}
        {!docked ? (
          <>
            <OverlaySheet
              ariaLabel={t("console.website.panel.start")}
              isOpen={startSheet}
              size="md"
              onOpenChange={setStartSheet}
            >
              <EditorDrawer
                hideCancel
                plain
                subtitle={startCount}
                title={t.dynamic("console.website.start.head", "Pages and sections")}
              >
                <div className="flex min-h-0 flex-1 flex-col">{startPanel(false)}</div>
              </EditorDrawer>
            </OverlaySheet>
            <OverlaySheet
              ariaLabel={t("console.website.panel.end")}
              isOpen={endSheet}
              size="md"
              onOpenChange={setEndSheet}
            >
              <EditorDrawer hideCancel plain title={t("console.website.panel.end")}>
                <div className="flex min-h-0 flex-1 flex-col">{asidePanel}</div>
              </EditorDrawer>
            </OverlaySheet>
          </>
        ) : null}

        <SectionLibrary
          afterName={
            selectedSection && selectedSection.page.id === page?.id
              ? sectionName(selectedSection.section.id)
              : null
          }
          count={page?.sections.length ?? 0}
          isFull={!!page && page.sections.length >= SITE_LIMITS.sectionsPerPage}
          isOpen={libraryOpen}
          max={SITE_LIMITS.sectionsPerPage}
          pageName={pageName}
          onChoose={onAddSection}
          onChooseAnnouncement={() => {
            setTab("pages");
            // The bar is added empty (nothing shows until it has a message), then edited here.
            if (!doc.announcement)
              edit((d) => ({ ...d, announcement: { text: {}, link: null } }), "frame:announcement");
            setSelection({ type: "frame", part: "announcement" });
          }}
          onOpenChange={setLibraryOpen}
        />
        {going.dialogs}
        <SettingsDrawer
          {...lp}
          doc={doc}
          edit={edit}
          isOpen={settingsOpen}
          siteHost={siteHost}
          view={view}
          onGoToSection={(id) => {
            setSettingsOpen(false);
            onPreviewSelect(id);
          }}
          onOpenChange={setSettingsOpen}
          onOpenPolicies={() => setPoliciesOpen(true)}
          onOpenWords={() => setWordsOpen(true)}
          onBeforeRevert={draft.pauseSaves}
          onReverted={onReverted}
        />
        <PublishDialog
          BrandSummary={slots.PublishBrandSummary}
          doc={doc}
          isOpen={publishOpen}
          lang={lang}
          saved={draft.status.kind === "saved"}
          siteHost={siteHost}
          version={draft.version}
          view={view}
          onConfirmBeta={confirmBeta}
          onConflict={onConflict}
          onGoToSection={onPreviewSelect}
          onOpenChange={setPublishOpen}
          onPublished={preview.renew}
        />
        <SchedulePublishDialog
          doc={doc}
          lang={lang}
          saved={draft.status.kind === "saved"}
          siteHost={siteHost}
          version={draft.version}
          view={view}
          onConfirmBeta={confirmBeta}
          onConflict={onConflict}
          onPublished={preview.renew}
        />
        <WordsDrawer
          academyName={academyName}
          isOpen={wordsOpen}
          lang={lang}
          onOpenChange={setWordsOpen}
        />
        <PoliciesDrawer
          {...lp}
          isOpen={policiesOpen}
          origin={siteOrigin}
          preview={preview}
          siteHost={siteHost}
          onOpenChange={setPoliciesOpen}
        />
        <FormsSettingsDrawer
          academyName={academyName}
          isOpen={formsOpen}
          onOpenChange={setFormsOpen}
        />
        <WebsiteStart
          beforeCreate={draft.pauseSaves}
          open={startOpen}
          origin={siteOrigin}
          preview={preview}
          onClose={() => setStartOpen(false)}
          onCreated={onReverted}
        />
      </div>
    </Provider>
  );
}

function PassThrough({ children }: { children: ReactNode }) {
  return <>{children}</>;
}

/** The page's public address without the scheme, as the preview's caption shows it. */
function publicAddress(host: string, lang: SiteLocale, defaultLocale: SiteLocale, path: string) {
  const prefix = lang === defaultLocale ? "" : `/${lang}`;
  const rest = path === "/" ? (prefix ? "" : "/") : path;
  return `${host}${prefix}${rest}`;
}

/** The autosave's problems that need words above the editor (the top bar has the short form). */
function StatusNotices({
  draft,
  onReload,
}: {
  draft: WebsiteDraft;
  /** The shared live draft closed: load the editor again. */
  onReload?: () => void;
}) {
  const t = useT();
  const s = draft.status;
  return (
    <>
      {/* The shared live draft (sites.coedit): no editing while it is not connected. */}
      {s.kind === "reconnecting" ? (
        <Notice kind="warning" layout="banner" title={t("console.website.coedit.reconnecting")}>
          {t("console.website.coedit.reconnectingWhy")}
        </Notice>
      ) : null}
      {s.kind === "closed" ? (
        <Notice
          actions={
            onReload ? (
              <Button size="sm" variant="ghost" onPress={onReload}>
                {t("console.website.coedit.reload")}
              </Button>
            ) : null
          }
          kind="danger"
          layout="banner"
          title={t("console.website.coedit.closedTitle")}
        >
          {t("console.website.coedit.closedWhy")}
        </Notice>
      ) : null}
      {s.kind === "tooLarge" ? (
        <Notice kind="warning" layout="banner" title={t("console.website.save.tooLarge")}>
          {t("console.website.save.tooLargeWhy", {
            size: Math.ceil(s.bytes / 1024),
            max: SITE_V2_LIMITS.documentBytes / 1024,
          })}
        </Notice>
      ) : null}
      {s.kind === "invalid" ? (
        <Notice kind="warning" layout="banner" title={t("console.website.save.invalid")}>
          {t("console.website.save.invalidWhy", { problem: s.problem })}
        </Notice>
      ) : null}
      {/* A refused save says why in words (a choice this person may no longer make, the plan):
          the top bar's tooltip alone reaches neither keyboard nor screen-reader users. */}
      {s.kind === "error" ? (
        <Notice kind="warning" layout="banner" title={t("console.website.save.failed")}>
          {errorSentence(s.error)}
        </Notice>
      ) : null}
    </>
  );
}

/** The end panel: the head (what is selected, where it is) and the settings of the selection. */
function EndPanel({
  doc,
  selection,
  lang,
  edit,
  canShowFees,
  slots,
  onSectionAction,
  onSelect,
}: {
  doc: SiteDocumentV2;
  selection: Selection;
  lang: SiteLocale;
  edit: WebsiteDraft["edit"];
  canShowFees: boolean;
  slots: WebsiteEditorSlots;
  onSectionAction: (id: string, a: SectionAction) => void;
  onSelect: (s: Selection) => void;
}) {
  const t = useT();
  const lp = { lang, defaultLocale: doc.defaultLocale };
  const pageName = (p: { title: SiteDocumentV2["pages"][number]["title"]; path: string }) =>
    p.title[lang] || p.title[doc.defaultLocale] || p.path;

  if (!selection)
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="flex min-h-14 shrink-0 items-center border-b border-separator px-4 py-2">
          <h2 className="type-small leading-snug font-semibold!">
            {t("console.website.panel.nothingTitle")}
          </h2>
        </div>
        <div className="flex flex-1 flex-col items-center justify-center gap-2 px-6 text-center">
          <Layers aria-hidden className="size-5 text-muted" />
          <p className="max-w-[240px] type-small leading-snug text-muted">
            {t("console.website.panel.nothing")}
          </p>
        </div>
      </div>
    );

  if (selection.type === "section") {
    const at = findSection(doc, selection.id);
    if (!at) return null;
    const count = at.page.sections.length;
    const kind = t.dynamic(`console.website.kind.${at.section.kind}`, at.section.kind);
    // The line under the title says where the section sits (boards: "On Home · after Hero").
    const before = at.index > 0 ? at.page.sections[at.index - 1] : null;
    const where = before
      ? t("console.website.panel.whereAfter", {
          page: pageName(at.page),
          section: t.dynamic(`console.website.kind.${before.kind}`, before.kind),
        })
      : t("console.website.panel.whereBelowHeader", { page: pageName(at.page) });
    const label = (a: SectionAction) => t.dynamic(`console.website.sectionAction.${a}`, a);
    return (
      <PanelShell
        action={
          <ActionsMenu
            actions={sectionActions(at.section, at.index, count, label)}
            label={t("console.website.sectionActionsFor", { name: kind })}
            onAction={(a) => onSectionAction(at.section.id, a as SectionAction)}
          />
        }
        caption={where}
        status={<SectionStatus section={at.section} />}
        title={kind}
      >
        <SectionForm
          {...lp}
          LiveItems={slots.LiveItems}
          canShowFees={canShowFees}
          locales={doc.locales}
          section={at.section}
          onChange={(next) =>
            edit(
              (d) => withoutGoneOffer(updateSection(d, selection.id, () => next)),
              `section:${selection.id}`,
            )
          }
        />
      </PanelShell>
    );
  }

  if (selection.type === "page") {
    const p = doc.pages.find((x) => x.id === selection.id);
    if (!p) return null;
    return (
      <PanelShell caption={p.path} title={t("console.website.page.settings")}>
        <PageForm
          {...lp}
          page={p}
          onChange={(patch) => edit((d) => updatePage(d, p.id, patch), `page:${p.id}`)}
        />
      </PanelShell>
    );
  }

  const title = t.dynamic(`console.website.frame.${selection.part}`, selection.part);
  return (
    <PanelShell
      action={
        selection.part === "announcement" ? (
          <ActionsMenu
            actions={[
              {
                id: "remove",
                label: t("console.website.announcement.remove"),
                tone: "danger",
              },
            ]}
            label={t("console.website.sectionActionsFor", { name: title })}
            onAction={() => {
              edit((d) => ({ ...d, announcement: null }), "frame:announcement");
              onSelect({ type: "frame", part: "header" });
            }}
          />
        ) : undefined
      }
      caption={
        selection.part === "announcement"
          ? t("console.website.announcement.where")
          : t("console.website.panel.everyPage")
      }
      title={title}
    >
      {selection.part === "announcement" ? (
        <AnnouncementForm
          {...lp}
          doc={doc}
          value={doc.announcement}
          onChange={(announcement) => edit((d) => ({ ...d, announcement }), "frame:announcement")}
        />
      ) : selection.part === "header" ? (
        <div className="flex flex-col gap-5">
          {/* The bar above the header is set here too (the section list has no row for it). */}
          <Pressable
            className="flex min-h-10 items-center gap-2 rounded-control border border-field-border bg-field-background px-3 text-start data-[hovered=true]:bg-surface-secondary"
            onPress={() => onSelect({ type: "frame", part: "announcement" })}
          >
            <Megaphone aria-hidden className="size-4 shrink-0 text-muted" />
            <span className="type-small min-w-0 flex-1 truncate font-medium!">
              {t("console.website.frame.announcement")}
            </span>
            <span className="type-caption text-muted">
              {doc.announcement ? t("console.website.frame.on") : t("console.website.frame.off")}
            </span>
            <ChevronRight aria-hidden className="size-4 shrink-0 text-muted rtl:-scale-x-100" />
          </Pressable>
          <HeaderForm
            {...lp}
            value={doc.header}
            onChange={(header) => edit((d) => ({ ...d, header }), "frame:header")}
          />
        </div>
      ) : (
        <FooterForm
          {...lp}
          value={doc.footer}
          onChange={(footer) => edit((d) => ({ ...d, footer }), "frame:footer")}
        />
      )}
    </PanelShell>
  );
}

/** The end panel's head (title, where it is, its actions) over its scrolling body. */
function PanelShell({
  title,
  caption,
  action,
  status,
  children,
}: {
  title: string;
  caption: string;
  action?: ReactNode;
  /** The chip beside the actions ("Scheduled", "Live", "On"): a word and a mark. */
  status?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex min-h-14 shrink-0 items-center gap-2 border-b border-separator px-4 py-2">
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <h2 className="type-small truncate font-semibold!">{title}</h2>
          <span className="type-caption truncate text-muted">{caption}</span>
        </span>
        {status}
        {action}
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto p-4">{children}</div>
    </div>
  );
}
