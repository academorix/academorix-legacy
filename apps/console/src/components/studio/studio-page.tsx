import { useFlag, useStudioTeams } from "@academorix/api/react";
import { useTenant } from "@academorix/tenancy";
import { Xmark } from "@gravity-ui/icons";
import { Button, Modal, Tooltip } from "@heroui/react";
import { createContext, Suspense, useContext, useState, type ReactNode } from "react";
import { useLocation, useNavigate } from "react-router";

import { ErrorNote, PageHeader, RowsSkeleton } from "@/components/dashboard/ui";
import { PageTabs } from "@/components/dashboard/layout/page-tabs";
import { EmptyState } from "@/components/platform/empty-state";
import { classifyError } from "@/components/platform/errors";
import { useT } from "@/lib/i18n";

import {
  STUDIO_EDITOR_CLOSE,
  STUDIO_EDITOR_LABEL,
  STUDIO_SECTION_LABEL,
  STUDIO_SECTIONS,
  studioAccessOf,
  studioSectionHref,
  studioSectionOf,
  type StudioAccess,
  type StudioEditorKind,
  type StudioSection,
} from "./studio-sections";

/*
 * Coach Studio's hub frame (StudioMap2, ui.md "Coach Studio on the approved canvas"): every Studio
 * page shares one PageHeader and the Studio section tabs under it (HeroUI Tabs as links, through
 * PageTabs), and a person the server refuses Studio to sees the Studio no-access state instead of
 * an empty list. The editors open over it as a focus modal (`StudioEditorSheet`).
 */

/** The Studio section tabs: each one changes the address; the current one is marked. */
export function StudioSectionTabs({ seasonTeamId }: { seasonTeamId?: string | null }) {
  const t = useT();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const current = studioSectionOf(pathname) ?? "home";
  return (
    <PageTabs<StudioSection>
      ariaLabel={t("console.studio.kit.coachStudio")}
      param={false}
      tabs={STUDIO_SECTIONS.map((id) => ({ id, label: t(STUDIO_SECTION_LABEL[id]) }))}
      value={current}
      onChange={(id) => {
        if (id !== current) void navigate(studioSectionHref(id, seasonTeamId));
      }}
    />
  );
}

/** What a person the server refuses Coach Studio to sees (a viewer): never an empty list. */
export function StudioNoAccess({ academy }: { academy: string | null }) {
  const t = useT();
  return (
    <div data-testid="studio-no-access">
      <EmptyState
        pictogram="session"
        title={t("console.studio.access.title")}
        why={
          academy
            ? t("console.studio.access.askNamed", { academy })
            : t("console.studio.access.ask")
        }
      />
    </div>
  );
}

/**
 * The Studio access answer: the teams read is the first thing every Studio page asks, and the
 * server refuses it (permission) to anyone without `studio.use`.
 */
export function useStudioAccess(): StudioAccess {
  const teams = useStudioTeams();
  return studioAccessOf(teams, (e) => classifyError(e) === "permission");
}

export interface StudioPageProps {
  /** The page's title (the `PageHeader`). */
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
  /** The document title. */
  documentTitle: string;
  /** The season plan's team, so the Season plan tab keeps it. */
  seasonTeamId?: string | null;
  children: ReactNode;
}

/** One Studio hub page: header, section tabs, then the page, or the Studio no-access state. */
export function StudioPage({
  title,
  description,
  actions,
  documentTitle,
  seasonTeamId,
  children,
}: StudioPageProps) {
  const t = useT();
  const teams = useStudioTeams();
  const access = useStudioAccess();
  const { tenant } = useTenant();
  return (
    <div className="space-y-5" data-studio-page="hub">
      <title>{documentTitle}</title>
      <PageHeader
        actions={access === "allowed" ? actions : undefined}
        description={description}
        title={title}
      />
      <StudioSectionTabs seasonTeamId={seasonTeamId} />
      {access === "loading" ? (
        <RowsSkeleton label={t("console.state.loading")} rows={4} />
      ) : access === "denied" ? (
        <StudioNoAccess academy={tenant?.name ?? null} />
      ) : access === "failed" ? (
        <ErrorNote error={teams.error} onRetry={() => void teams.refetch()} />
      ) : (
        children
      )}
    </div>
  );
}

const EditorSheetContext = createContext<{
  close(): void;
  kind: StudioEditorKind;
  /** Where the editor's own floating parts (context menu, drag preview) portal inside the modal. */
  portal: HTMLElement | null;
} | null>(null);

/** Inside the editor's focus modal: the frame skips the page chrome and draws a Close button. */
export function useStudioEditorSheet() {
  return useContext(EditorSheetContext);
}

/**
 * The element a Studio editor portals its floating parts into: inside the focus modal (which keeps
 * focus and hides what is outside it), else the page body.
 */
export function useStudioPortal(): HTMLElement | null {
  const sheet = useContext(EditorSheetContext);
  if (sheet) return sheet.portal;
  return typeof document === "undefined" ? null : document.body;
}

/**
 * The editor as a focus modal over Coach Studio (screen less 12 px), with its own address: Close
 * and Back go to Coach Studio. Escape belongs to the editor (selection, follow), so the modal is
 * not dismissed by it or by a press outside; leaving with unsaved changes asks in the editor.
 */
export function StudioEditorSheet({
  kind,
  label,
  children,
}: {
  kind: StudioEditorKind;
  label: string;
  children: ReactNode;
}) {
  const navigate = useNavigate();
  const close = () => void navigate("/studio");
  const [portal, setPortal] = useState<HTMLElement | null>(null);
  return (
    <Modal.Backdrop isKeyboardDismissDisabled isOpen isDismissable={false}>
      <Modal.Container className="p-1.5 sm:p-1.5" size="cover">
        <Modal.Dialog
          aria-label={label}
          className="flex h-full min-h-0 flex-col overflow-hidden rounded-surface p-0"
          data-studio-editor-sheet={kind}
        >
          <EditorSheetContext.Provider value={{ close, kind, portal }}>
            <Suspense fallback={<RowsSkeleton label={label} rows={8} />}>{children}</Suspense>
          </EditorSheetContext.Provider>
          <div ref={setPortal} data-slot="studio-sheet-portal" />
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}

/** The editor header's first control inside the focus modal: "Close the editor. The board is saved". */
export function StudioEditorClose() {
  const t = useT();
  const sheet = useStudioEditorSheet();
  if (!sheet) return null;
  const label = t(STUDIO_EDITOR_CLOSE[sheet.kind]);
  return (
    <Tooltip delay={300}>
      <Button isIconOnly aria-label={label} size="sm" variant="ghost" onPress={sheet.close}>
        <Xmark aria-hidden className="size-4" />
      </Button>
      <Tooltip.Content>{label}</Tooltip.Content>
    </Tooltip>
  );
}

/**
 * An editor route under `/studio` (route element): with `studio.layout.v2` on it opens as the focus
 * modal over Coach Studio; off, the old full-page editor renders as before (Studio home steps aside).
 */
export function StudioEditorFrame({
  kind,
  children,
}: {
  kind: StudioEditorKind;
  children: ReactNode;
}) {
  const t = useT();
  const v2 = useFlag("studio.layout.v2");
  if (!v2) return children;
  return (
    <StudioEditorSheet kind={kind} label={t(STUDIO_EDITOR_LABEL[kind])}>
      {children}
    </StudioEditorSheet>
  );
}
