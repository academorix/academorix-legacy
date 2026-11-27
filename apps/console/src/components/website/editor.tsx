import type { SiteEditorV2View } from "@academorix/api";
import { useSitePreview } from "@academorix/api/react";
import {
  SITE_LIMITS,
  SITE_POLICY_PATHS,
  SITE_POLICY_TITLES,
  SITE_V2_LIMITS,
  siteChanges,
  type SiteDocumentV2,
  type SiteLocale,
  type SitePolicyKind,
  type SiteSectionKindV2,
} from "@academorix/domain";
import { Button, Tabs } from "@heroui/react";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { useNavigate } from "react-router";

import { useMediaQuery } from "@/components/dashboard/crud";
import { OverlaySheet, ResourceDrawer } from "@/components/dashboard/drawer";
import { useShellChrome } from "@/components/dashboard/layout/shell-layout";
import { EmptyState, errorSentence, Notice, notify, useShortcut } from "@/components/platform";
import { WorkSurfaceSheet, useWorkSurfaceSheet } from "@/components/platform/shell/work-surface";
import { workPanelMode } from "@/components/platform/shell/work-surface-model";
import { useT } from "@/lib/i18n";

import { DesignTab } from "./design-tab";
import { AnnouncementForm, FooterForm, HeaderForm, PageForm } from "./frame-forms";
import { PagesTab, type PageAction, type Selection } from "./pages-tab";
import { PreviewFrame } from "./preview-frame";
import { PublishDialog } from "./publish-dialog";
import { SectionForm } from "./section-forms";
import { SectionLibrary } from "./section-library";
import type { SectionAction } from "./section-list";
import { SettingsDrawer } from "./settings-drawer";
import type { WebsiteEditorSlots } from "./slot-types";
import { TopBar } from "./top-bar";
import { CoeditPeersProvider } from "./coedit-context";
import { useSharedWebsiteDraft } from "./use-shared-website-draft";
import { useWebsiteDraft, type WebsiteDraft } from "./use-website-draft";
import {
  addPage,
  addPolicyPage,
  addSection,
  changeCount,
  duplicateSection,
  findSection,
  moveSectionBy,
  moveSectionTo,
  movePage,
  removePage,
  removeSection,
  setSectionHidden,
  updatePage,
  updateSection,
  type Device,
  type PreviewMissing,
  type PreviewSurface,
} from "./website-model";

/*
 * The Website editor (plan sites-builder-2026-11-12 §3; ui.md §5d): full screen over the console,
 * one draft with local undo / redo and autosave, the live preview in the middle, the settings of
 * the selection on the end side, one Publish. Owners and admins (`site.content.edit`); the server
 * re-checks everything it is sent. At phone width: a read-only preview and Publish.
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
  /** The classic site is back (Settings): reload. */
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
/** The preview could not be ended (`marketing_preview_could_not_be_ended`): its coded sentence. */
const reportPreviewEndFailed = (e: unknown) => {
  notify.apiError(e);
};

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
  const wide = useMediaQuery("(min-width: 1024px)");
  // The end panel: docked from 1024 px, a side drawer from 1000, a bottom sheet below (W10).
  const panelMode = workPanelMode({ phone, sheet: useWorkSurfaceSheet(), dock: wide });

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
  // Ending the token when the editor closes is fire-and-forget; a failure is a danger toast (ACA-2463).
  const preview = useSitePreview(!!siteOrigin, { onEndFailed: reportPreviewEndFailed });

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

  const onAddPolicy = (kind: SitePolicyKind) => {
    const r = addPolicyPage(
      draft.latest(),
      { path: SITE_POLICY_PATHS[kind], title: SITE_POLICY_TITLES[kind] },
      { pages: SITE_LIMITS.pages, menuLinks: SITE_LIMITS.menuLinks },
      idTag,
      draft.shared?.takenIds(),
    );
    if (!r) return;
    edit(() => r.doc);
    setPageId(r.pageId);
    setSelection({ type: "page", id: r.pageId });
  };

  const onAddSection = (kind: SiteSectionKindV2) => {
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

  // A section chosen in the preview: open its page's list and its settings.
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

  const goBack = () => {
    // Back where the person came from; a link opened straight here goes to Settings → Website.
    const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0;
    if (idx > 0) void navigate(-1);
    else void navigate("/settings/website");
  };

  const endPanel = (
    <EndPanel
      canShowFees={view.canShowFees}
      doc={doc}
      edit={edit}
      lang={lang}
      selection={selection}
      slots={slots}
    />
  );
  const Surface = surface === "website" ? null : slots.surfaces?.[surface];
  const Provider = slots.Provider ?? PassThrough;

  return (
    <Provider selectedSectionId={selectedSectionId}>
      <div className="fixed inset-0 z-40 flex flex-col bg-background" data-testid="website-editor">
        <title>{t("console.website.docTitle", { academy: academyName })}</title>
        <TopBar
          Presence={slots.Presence}
          academyName={academyName}
          canPublish={canPublish}
          canRedo={draft.canRedo}
          canUndo={draft.canUndo}
          compact={phone}
          device={device}
          lang={lang}
          locales={doc.locales}
          save={draft.status}
          standing={standing}
          surface={surface}
          onBack={goBack}
          onDevice={setDevice}
          onLang={setLang}
          onPublish={() => setPublishOpen(true)}
          onRedo={draft.redo}
          onRetry={draft.retry}
          onSettings={() => setSettingsOpen(true)}
          onSurface={setSurface}
          onUndo={draft.undo}
        />
        {banner}
        <StatusNotices draft={draft} phone={phone} onReload={onClosed} />

        <div className="flex min-h-0 flex-1">
          {phone ? null : (
            <aside
              aria-label={t("console.website.panel.start")}
              className="w-[300px] shrink-0 overflow-y-auto border-e border-separator bg-surface p-3"
            >
              <Tabs selectedKey={tab} onSelectionChange={(k) => setTab(k as typeof tab)}>
                <Tabs.ListContainer>
                  <Tabs.List aria-label={t("console.website.panel.start")}>
                    {(["pages", "design", "brand"] as const).map((id) => (
                      <Tabs.Tab key={id} id={id}>
                        {t.dynamic(`console.website.tab.${id}`, id)}
                        <Tabs.Indicator />
                      </Tabs.Tab>
                    ))}
                  </Tabs.List>
                </Tabs.ListContainer>
                <Tabs.Panel className="pt-4" id="pages">
                  {page ? (
                    <PagesTab
                      Marker={slots.SectionMarker}
                      doc={doc}
                      lang={lang}
                      pageId={page.id}
                      selection={selection}
                      onAddPage={onAddPage}
                      onAddPolicy={onAddPolicy}
                      onAddSection={() => setLibraryOpen(true)}
                      onOpenPage={(id) => {
                        setPageId(id);
                        setSelection(null);
                      }}
                      onPageAction={onPageAction}
                      onReorder={onReorder}
                      onSectionAction={onSectionAction}
                      onSelect={setSelection}
                    />
                  ) : null}
                </Tabs.Panel>
                <Tabs.Panel className="pt-4" id="design">
                  <DesignTab
                    design={doc.design}
                    onChange={(design) => edit((d) => ({ ...d, design }))}
                  />
                </Tabs.Panel>
                <Tabs.Panel className="pt-4" id="brand">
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
              </Tabs>
            </aside>
          )}

          <main
            aria-label={t("console.website.panel.preview")}
            className="flex min-w-0 flex-1 flex-col bg-surface-secondary p-3"
          >
            {surface === "website" ? (
              <PreviewFrame
                defaultLocale={doc.defaultLocale}
                device={phone ? "desktop" : device}
                lang={lang}
                missing={previewMissing ?? null}
                origin={siteOrigin}
                pageName={page ? page.title[lang] || page.path : ""}
                path={page?.path ?? "/"}
                preview={preview}
                savedVersion={draft.version}
                selectedSectionId={selectedSectionId}
                onSelect={onPreviewSelect}
              />
            ) : Surface ? (
              <Surface lang={lang} />
            ) : (
              <EmptyState
                pictogram="report"
                title={t("console.website.surface.soon")}
                why={t("console.website.surface.soonWhy")}
              />
            )}
          </main>

          {panelMode === "dock" ? (
            <aside
              aria-label={t("console.website.panel.end")}
              className="w-[340px] shrink-0 overflow-y-auto border-s border-separator bg-surface p-3"
            >
              {endPanel}
            </aside>
          ) : null}
        </div>

        {/* 1000 to 1023 px: the selection's settings open as a drawer. */}
        {panelMode === "drawer" ? (
          <OverlaySheet
            ariaLabel={t("console.website.panel.end")}
            isOpen={selection !== null}
            size="md"
            onOpenChange={(open) => !open && setSelection(null)}
          >
            <ResourceDrawer hideCancel title={t("console.website.panel.end")}>
              {endPanel}
            </ResourceDrawer>
          </OverlaySheet>
        ) : null}
        {/* Below 1000 px: one bottom sheet, opening at half so the preview stays in sight. */}
        {panelMode === "sheet" ? (
          <WorkSurfaceSheet
            ariaLabel={t("console.website.panel.end")}
            isOpen={selection !== null}
            testId="website-end-sheet"
            onOpenChange={(open) => !open && setSelection(null)}
          >
            <div className="px-4 pt-1">{endPanel}</div>
          </WorkSurfaceSheet>
        ) : null}

        <SectionLibrary
          isFull={!!page && page.sections.length >= SITE_LIMITS.sectionsPerPage}
          isOpen={libraryOpen}
          onChoose={onAddSection}
          onOpenChange={setLibraryOpen}
        />
        <SettingsDrawer
          {...lp}
          doc={doc}
          edit={edit}
          isOpen={settingsOpen}
          siteHost={siteOrigin ? new URL(siteOrigin).host : null}
          view={view}
          onOpenChange={setSettingsOpen}
          onBeforeRevert={draft.pauseSaves}
          onReverted={onReverted}
        />
        <PublishDialog
          BrandSummary={slots.PublishBrandSummary}
          doc={doc}
          isOpen={publishOpen}
          lang={lang}
          version={draft.version}
          view={view}
          onConflict={onConflict}
          onOpenChange={setPublishOpen}
          onPublished={preview.renew}
        />
      </div>
    </Provider>
  );
}

function PassThrough({ children }: { children: ReactNode }) {
  return children;
}

/** The autosave's problems that need words above the editor (the top bar has the short form). */
function StatusNotices({
  draft,
  phone,
  onReload,
}: {
  draft: WebsiteDraft;
  phone: boolean;
  /** The shared live draft closed: load the editor again. */
  onReload?: () => void;
}) {
  const t = useT();
  const s = draft.status;
  return (
    <>
      {phone ? (
        <Notice kind="info" layout="banner">
          {t("console.website.phoneReadOnly")}
        </Notice>
      ) : null}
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
              <Button size="sm" variant="secondary" onPress={onReload}>
                {t("console.website.coedit.reload")}
              </Button>
            ) : null
          }
          kind="warning"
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

/** The end panel: the settings of what is selected. */
function EndPanel({
  doc,
  selection,
  lang,
  edit,
  canShowFees,
  slots,
}: {
  doc: SiteDocumentV2;
  selection: Selection;
  lang: SiteLocale;
  edit: WebsiteDraft["edit"];
  canShowFees: boolean;
  slots: WebsiteEditorSlots;
}) {
  const t = useT();
  const lp = { lang, defaultLocale: doc.defaultLocale };
  if (!selection)
    return <p className="type-small px-1 py-2 text-muted">{t("console.website.panel.nothing")}</p>;

  if (selection.type === "section") {
    const at = findSection(doc, selection.id);
    if (!at) return null;
    return (
      <div className="grid gap-3">
        <h2 className="type-body font-semibold">
          {t.dynamic(`console.website.kind.${at.section.kind}`, at.section.kind)}
        </h2>
        <SectionForm
          {...lp}
          LiveItems={slots.LiveItems}
          canShowFees={canShowFees}
          locales={doc.locales}
          section={at.section}
          onChange={(next) =>
            edit((d) => updateSection(d, selection.id, () => next), `section:${selection.id}`)
          }
        />
      </div>
    );
  }

  if (selection.type === "page") {
    const p = doc.pages.find((x) => x.id === selection.id);
    if (!p) return null;
    return (
      <div className="grid gap-3">
        <h2 className="type-body font-semibold">{t("console.website.page.settings")}</h2>
        <PageForm
          {...lp}
          page={p}
          onChange={(patch) => edit((d) => updatePage(d, p.id, patch), `page:${p.id}`)}
        />
      </div>
    );
  }

  const title = t.dynamic(`console.website.frame.${selection.part}`, selection.part);
  return (
    <div className="grid gap-3">
      <h2 className="type-body font-semibold">{title}</h2>
      {selection.part === "announcement" ? (
        <AnnouncementForm
          {...lp}
          value={doc.announcement}
          onChange={(announcement) => edit((d) => ({ ...d, announcement }), "frame:announcement")}
        />
      ) : selection.part === "header" ? (
        <HeaderForm
          {...lp}
          value={doc.header}
          onChange={(header) => edit((d) => ({ ...d, header }), "frame:header")}
        />
      ) : (
        <FooterForm
          {...lp}
          value={doc.footer}
          onChange={(footer) => edit((d) => ({ ...d, footer }), "frame:footer")}
        />
      )}
    </div>
  );
}
