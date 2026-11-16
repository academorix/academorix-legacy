import { isApiError, type SiteEditorV2View, type SiteTemplateChoice } from "@academorix/api";
import {
  useAdminEvents,
  useAdminSports,
  useAdminStructure,
  useAdminTeams,
  useMintSitePreviewDocument,
  useSaveSiteV2,
  useSiteEditorV2,
  type SitePreviewState,
} from "@academorix/api/react";
import {
  SITE_GROUP_FLOOR,
  SITE_CORE_LOCALES,
  SITE_LOCALES,
  SITE_V2_LIMITS,
  STARTER_LAYOUTS,
  buildStarterDocument,
  type StarterInput,
  shareSportName,
  siteSafetyProblems,
  siteV2Problems,
  starterOffered,
  starterReadiness,
  type SiteDesign,
  type StarterLayout,
  type SiteDocumentV2,
  type SiteLocale,
  type SitePreset,
  type SiteText,
  type SportKey,
} from "@academorix/domain";
import { useTenant } from "@academorix/tenancy";
import {
  Calendar,
  CircleCheck,
  CircleInfo,
  Thunderbolt,
  Clock,
  Comments,
  Globe,
  House,
  ListUl,
  MapPin,
  Display,
  Palette,
  Pencil,
  Persons,
  Shield,
  Smartphone,
  TriangleExclamation,
} from "@gravity-ui/icons";
import { Button, Radio, RadioGroup, Skeleton } from "@heroui/react";
import { useOne } from "@refinedev/core";
import { clsx } from "clsx";
import { useCallback, useEffect, useMemo, useState, type ReactNode, type SVGProps } from "react";

import { useMediaQuery } from "@/components/dashboard/crud/use-media-query";
import { OverlaySheet } from "@/components/dashboard/drawer";

import { formatDateTime, formatTime } from "@/components/dashboard/datetime";
import {
  ErrorState,
  errorSentence,
  ModePreview,
  Notice,
  StatusChip,
  notify,
} from "@/components/platform";
import { useI18n, useT } from "@/lib/i18n";

import { LangText, PictureChoice } from "./fields";
import { LanguageSwitch, useLanguageName } from "./language-switch";
import { teamOptions, trialOptions } from "./live-choices";
import { PreviewFrame } from "./preview-frame";
import { PublishConfirm } from "./publish-confirm";
import { startPages, type StartPageRow } from "./start-pages";
import { useSiteTemplatePreview, useSiteTemplates } from "./wording-api";
import { useOwnDomainPrice } from "./publish-words";
import { siteOrigin, type Device } from "./website-model";
import { EditorDrawer, EditorSegment, EditorStepStrip } from "./editor-bits";

/*
 * Create your website (canvas EditorStart, SiteTemplates): a drawer over the scrim in three steps.
 *   1 Template            four picture cards (One page, Multi-branch, Multi-sport, Full) with the
 *                         one the academy's structure suggests and why, the ones its structure
 *                         can't use disabled with what they need, and the pages it creates
 *   2 Look and headline   Bold / Clean / Night, light or dark, the headline and the small line
 *                         above it (the sports' names in each language by default)
 *   3 From your records   what is filled from the academy's own records and what needs a look,
 *                         the free address and the Own domain add-on line from the price book
 * "Create the draft" builds the starting document from the template's words the server sent (`buildStarterDocument`, checked by
 * the domain's draft check) and saves it through the same draft save and version guard as the
 * autosave; nothing is public until someone publishes. A saved draft is replaced only after
 * "Replace your draft?".
 *
 * Props: `open` / `onClose` (the editor mounts it); `onCreated` reloads the editor from the new
 * draft and `beforeCreate` stops the autosave first (the editor's `pauseSaves`), as for History.
 */

type Step = 0 | 1 | 2;

const SITES_APEX = (import.meta.env.VITE_SITES_APEX as string | undefined) ?? null;
const SITES_ORIGIN = (import.meta.env.VITE_SITES_PREVIEW_ORIGIN as string | undefined) ?? null;
const PRESETS = ["bold", "clean", "night"] as const satisfies readonly SitePreset[];
const MODES = ["system", "light", "dark"] as const satisfies readonly SiteDesign["mode"][];
const TRIAL_WINDOW_DAYS = 180;

export function WebsiteStart({
  open,
  onClose,
  onCreated,
  beforeCreate,
  preview,
  origin = null,
}: {
  open: boolean;
  onClose: () => void;
  /** The draft is now the template: reload the editor from the server's copy. */
  onCreated?: () => void;
  /** Before the draft is replaced: stop autosaving; resolves with "resume". */
  beforeCreate?: () => Promise<() => void>;
  /** The editor's preview token: with it and an origin, the live preview sits beside the steps. */
  preview?: SitePreviewState;
  /** The academy site's origin for the preview frame. */
  origin?: string | null;
}) {
  const t = useT();
  const wide = useMediaQuery(SIDE_BY_SIDE);
  const side = wide && !!preview && !!origin ? { preview, origin } : null;
  return (
    <OverlaySheet
      ariaLabel={t("console.website.start.title")}
      isOpen={open}
      size={side ? "full" : "lg"}
      onOpenChange={(o) => !o && onClose()}
    >
      {open ? (
        <StartBody
          beforeCreate={beforeCreate}
          side={side}
          onClose={onClose}
          onCreated={onCreated}
        />
      ) : null}
    </OverlaySheet>
  );
}

/** The live preview beside the steps from here (ui.md §5 "Editors with a live result"). */
const SIDE_BY_SIDE = "(min-width: 1180px)";

interface Side {
  preview: SitePreviewState;
  origin: string;
}

/** The steps' column beside the preview pane (or the drawer alone without one). */
function WithPane({ pane, children }: { pane: ReactNode; children: ReactNode }) {
  return (
    <div className="flex h-full min-h-0 w-full">
      {pane}
      <div className="flex h-full min-h-0 w-[640px] shrink-0 flex-col">{children}</div>
    </div>
  );
}

/** The academy's records the start reads (each from its owning service's own console list). */
interface Records {
  shape: { branches: number; sports: number };
  branches: { ref: string; name: string; hasLocation: boolean }[];
  sports: SportKey[];
  programmes: number;
  trials: number;
  email: string | null;
  phone: string | null;
}

function useRecords(): {
  data: Records | null;
  pending: boolean;
  error: unknown;
  retry: () => void;
} {
  const structure = useAdminStructure();
  const sports = useAdminSports();
  const teams = useAdminTeams();
  const [range] = useState(() => {
    const from = new Date();
    const to = new Date(from.getTime() + TRIAL_WINDOW_DAYS * 86_400_000);
    return { from: from.toISOString(), to: to.toISOString(), now: from.getTime() };
  });
  const events = useAdminEvents({ from: range.from, to: range.to, kind: "trial" });
  const org =
    structure.data?.organizations.find((o) => o.organization.isDefault) ??
    structure.data?.organizations[0] ??
    null;
  // The academy profile's contact (Settings, General of the organisation).
  const contact = useOne<{ id: string; values: Record<string, unknown> }>({
    resource: "scope-settings",
    id: org ? `${org.organization.scopeId}:general` : "",
    queryOptions: { enabled: !!org },
    errorNotification: false,
  });

  const data = useMemo<Records | null>(() => {
    if (!structure.data) return null;
    const seen = new Map<string, Records["branches"][number]>();
    const branchSports = new Set<SportKey>();
    for (const o of structure.data.organizations)
      for (const { branch: b } of o.branches) {
        for (const s of b.sports) branchSports.add(s);
        if (!seen.has(b.scopeId))
          seen.set(b.scopeId, { ref: b.scopeId, name: b.name, hasLocation: !!b.location });
      }
    const enabled = sports.data?.sports.filter((s) => s.enabled).map((s) => s.sportKey) ?? [];
    const keys = enabled.length ? enabled : [...branchSports];
    const values = contact.result?.values ?? {};
    const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
    const branches = [...seen.values()].sort((a, b) => a.name.localeCompare(b.name));
    return {
      shape: { branches: branches.length, sports: keys.length },
      branches,
      sports: keys,
      programmes: teams.data
        ? teamOptions(teams.data, SITE_GROUP_FLOOR).filter((o) => !o.blocked).length
        : 0,
      trials: events.data ? trialOptions(events.data, range.now, formatDateTime).length : 0,
      email: str(values.email),
      phone: str(values.phone),
    };
  }, [structure.data, sports.data, teams.data, events.data, contact.result, range]);

  return {
    data,
    pending: structure.isPending,
    error: structure.error,
    retry: () => void structure.refetch(),
  };
}

/** The sports' names in each language the site speaks, joined (the line above the headline). */
const sportsLine = (keys: readonly SportKey[], locales: readonly SiteLocale[]): SiteText =>
  Object.fromEntries(
    locales.map((l) => [
      l,
      keys
        // The sport names are written for English, Arabic and Russian; any other language starts
        // with the English name (the academy's own words replace it).
        .map((k) => shareSportName(k, l === "ar" || l === "ru" ? l : "en"))
        .join(" · ")
        .slice(0, SITE_V2_LIMITS.eyebrow),
    ]),
  ) as SiteText;

function StartBody({
  onClose,
  onCreated,
  beforeCreate,
  side,
}: {
  onClose: () => void;
  onCreated?: () => void;
  beforeCreate?: () => Promise<() => void>;
  side: Side | null;
}) {
  const t = useT();
  const editor = useSiteEditorV2();
  const records = useRecords();
  const view = editor.data;
  // The starter templates come from the server (their words, pages and what each one needs).
  const templates = useSiteTemplates(records.data?.shape ?? {}, !!records.data);
  // Until the steps are ready, the pane keeps its place (an empty stage), so nothing jumps.
  const hold = (drawer: ReactNode) =>
    side ? (
      <WithPane
        pane={
          <div
            aria-hidden
            className="min-w-0 flex-1 border-e border-separator bg-surface-secondary"
          />
        }
      >
        {drawer}
      </WithPane>
    ) : (
      drawer
    );

  if (editor.isPending || records.pending || (!!records.data && templates.isPending))
    return hold(
      <EditorDrawer plain title={t("console.website.start.title")}>
        <div aria-busy className="grid gap-3">
          <Skeleton className="h-6 w-2/3 rounded-surface" />
          <div className="grid grid-cols-2 gap-3">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-36 rounded-surface" />
            ))}
          </div>
          <Skeleton className="h-48 w-full rounded-surface" />
        </div>
      </EditorDrawer>,
    );
  if (editor.isError || !view)
    return hold(
      <EditorDrawer plain title={t("console.website.start.title")}>
        <ErrorState error={editor.error} onRetry={() => void editor.refetch()} />
      </EditorDrawer>,
    );
  if (!records.data)
    return hold(
      <EditorDrawer plain title={t("console.website.start.title")}>
        <ErrorState error={records.error} onRetry={records.retry} />
      </EditorDrawer>,
    );
  if (templates.isError || !templates.data || templates.data.templates.length === 0)
    return hold(
      <EditorDrawer plain title={t("console.website.start.title")}>
        <ErrorState error={templates.error} onRetry={() => void templates.refetch()} />
      </EditorDrawer>,
    );
  return (
    <Wizard
      beforeCreate={beforeCreate}
      records={records.data}
      side={side}
      templates={templates.data.templates}
      suggestedKey={templates.data.suggested}
      view={view}
      onClose={onClose}
      onCreated={onCreated}
    />
  );
}

function Wizard({
  view,
  records,
  templates,
  suggestedKey,
  onClose,
  onCreated,
  beforeCreate,
  side,
}: {
  view: SiteEditorV2View;
  records: Records;
  templates: readonly SiteTemplateChoice[];
  suggestedKey: string | null;
  side: Side | null;
  onClose: () => void;
  onCreated?: () => void;
  beforeCreate?: () => Promise<() => void>;
}) {
  const t = useT();
  const { tenant, branding } = useTenant();
  const save = useSaveSiteV2();
  const d = view.draft.defaultLocale;
  const locales = view.draft.locales;
  const suggested =
    templates.find((c) => c.key === suggestedKey && c.offered)?.key ??
    templates.find((c) => c.offered)?.key ??
    templates[0]!.key;
  const homeHero = view.draft.pages
    .find((p) => p.path === "/")
    ?.sections.find((s) => s.kind === "hero");

  const [step, setStep] = useState<Step>(0);
  const [template, setTemplate] = useState<string>(suggested);
  const choice = templates.find((c) => c.key === template) ?? templates[0]!;
  const [preset, setPreset] = useState<SitePreset>(view.draft.design.preset);
  const [mode, setMode] = useState<SiteDesign["mode"]>(view.draft.design.mode);
  const [headline, setHeadline] = useState(
    (homeHero?.kind === "hero" ? homeHero.title[d] : "") || branding?.name || tenant?.name || "",
  );
  const autoLine = useMemo(() => sportsLine(records.sports, locales), [records.sports, locales]);
  // Typed by the owner: the default language only; untouched: every language from the sports.
  const [ownLine, setOwnLine] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);

  const starterInput = useMemo<StarterInput>(
    () => ({
      defaultLocale: d,
      locales,
      preset,
      mode,
      headline,
      eyebrow: ownLine === null ? autoLine : ({ [d]: ownLine } as SiteText),
      branchRefs: records.branches.map((b) => b.ref),
      email: records.email,
      phone: records.phone,
      fees: view.canShowFees,
    }),
    [d, locales, preset, mode, headline, ownLine, autoLine, records, view.canShowFees],
  );
  const doc = useMemo(
    () => buildStarterDocument(choice.layout, choice.words, starterInput),
    [choice, starterInput],
  );
  // The last step asks the server for the same document (no use is recorded): what it builds is
  // what is saved, and a refusal (a rule the server holds) is said before "Create the draft".
  const check = useSiteTemplatePreview(
    step === 2 ? template : null,
    step === 2 ? starterInput : null,
  );
  const refused =
    check.isError &&
    (isApiError(check.error, "invalid_argument") || isApiError(check.error, "failed_precondition"));
  const draftDoc = check.data?.document ?? doc;
  const pages = startPages(doc);
  const slug = tenant?.slug ?? "academy";
  const host = (() => {
    const o =
      siteOrigin(tenant?.slug, SITES_APEX, null) ?? siteOrigin(tenant?.slug, null, SITES_ORIGIN);
    return o ? new URL(o).host : null;
  })();

  const create = async () => {
    const problems = [
      ...siteV2Problems(draftDoc, { complete: false }),
      ...siteSafetyProblems(draftDoc),
    ];
    if (problems.length) {
      notify.danger(t("console.website.start.cantCreate"), { description: problems[0] });
      throw new Error(problems[0]);
    }
    const resume = await beforeCreate?.();
    try {
      await save.mutateAsync({ version: view.version, draft: draftDoc, template });
      notify.success(t("console.website.start.created", { count: pages.count }));
      onCreated?.();
      onClose();
    } catch (e) {
      resume?.();
      if (isApiError(e, "aborted")) notify.warning(t("console.website.publish.error.aborted"));
      else notify.apiError(e);
      throw e;
    }
  };
  // A draft already saved is replaced only after saying so.
  const onCreatePress = () => {
    if (view.version > 0) setAsking(true);
    else void create().catch(() => undefined);
  };

  const steps = (["template", "look", "records"] as const).map((id) => ({
    id,
    label: t.dynamic(`console.website.start.step.${id}`, id),
  }));

  const back =
    step > 0 ? (
      <Button size="sm" variant="ghost" onPress={() => setStep((s) => (s - 1) as Step)}>
        {step === 1
          ? t("console.website.start.backToTemplate")
          : t("console.website.start.backToLook")}
      </Button>
    ) : null;

  const drawer = (
    <EditorDrawer
      plain
      cancelLabel={t("console.drawer.cancel")}
      footerEnd={back}
      hideCancel={step > 0}
      subtitle={
        view.updatedAt
          ? t("console.website.start.draftSaved", { time: formatTime(view.updatedAt) })
          : undefined
      }
      primary={
        step === 0
          ? { label: t("console.website.start.toLook"), onPress: () => setStep(1) }
          : step === 1
            ? {
                label: t("console.website.start.toRecords"),
                isDisabled: !headline.trim(),
                onPress: () => setStep(2),
              }
            : {
                label: t("console.website.start.create"),
                isPending: save.isPending,
                isDisabled: refused,
                onPress: onCreatePress,
              }
      }
      title={t("console.website.start.title")}
      toolbar={
        <nav aria-label={t("console.website.start.steps")}>
          <EditorStepStrip
            doneLabel={t("console.website.start.stepDone")}
            label={t("console.website.start.steps")}
            names={steps.map((s) => String(s.label))}
            step={step}
          />
        </nav>
      }
    >
      {step === 0 ? (
        <TemplateStep
          defaultLocale={d}
          host={host}
          locales={locales}
          records={records}
          suggested={suggested}
          template={template}
          templates={templates}
          onTemplate={setTemplate}
        >
          <PagesList doc={doc} pages={pages} />
        </TemplateStep>
      ) : step === 1 ? (
        <div className="grid gap-5">
          <PictureChoice<SitePreset>
            fallback="bold"
            help={t("console.website.start.presetHelp")}
            label={t("console.website.start.style")}
            options={PRESETS.map((id) => ({
              id,
              label: t.dynamic(`console.website.design.presetName.${id}`, id),
              preview: <PresetMini preset={id} />,
            }))}
            value={preset}
            onChange={setPreset}
          />
          <PictureChoice<SiteDesign["mode"]>
            fallback="system"
            label={t("console.website.start.mode")}
            options={MODES.map((id) => ({
              id,
              label: t.dynamic(`console.website.design.modeName.${id}`, id),
              preview: <ModePreview mode={id} />,
            }))}
            value={mode}
            onChange={setMode}
          />
          <LangText
            isRequired
            defaultLocale={d}
            help={t("console.website.start.headlineHelp")}
            label={t("console.website.start.headline")}
            lang={d}
            maxLength={SITE_V2_LIMITS.title}
            value={{ [d]: headline }}
            onChange={(v) => setHeadline(v[d] ?? "")}
          />
          <LangText
            defaultLocale={d}
            help={t("console.website.start.eyebrowHelp")}
            label={t("console.website.start.eyebrow")}
            lang={d}
            maxLength={SITE_V2_LIMITS.eyebrow}
            value={{ [d]: ownLine ?? autoLine[d] ?? "" }}
            onChange={(v) => setOwnLine(v[d] ?? "")}
          />
          <p className="type-caption flex items-start gap-2 text-muted">
            <Palette aria-hidden className="mt-0.5 size-3.5 shrink-0" />
            {t("console.website.start.brandNote")}
          </p>
        </div>
      ) : (
        <RecordsStep
          count={pages.count}
          hasBranchPages={!!draftDoc.generated?.branch}
          host={host}
          refusal={refused ? errorSentence(check.error) : null}
          locales={locales}
          defaultLocale={d}
          records={records}
          slug={slug}
        />
      )}
      <PublishConfirm
        isOpen={asking}
        spec={
          asking
            ? {
                title: t("console.website.start.replaceTitle"),
                body: t("console.website.start.replaceBody", { count: pages.count }),
                note: t("console.website.start.replaceNote"),
                cancelLabel: t("console.website.history.keepDraft"),
                confirmLabel: t("console.website.start.replace"),
                tone: "accent",
              }
            : null
        }
        onConfirm={create}
        onOpenChange={setAsking}
      />
    </EditorDrawer>
  );
  if (!side) return drawer;
  return <WithPane pane={<StartPreview doc={doc} host={host} side={side} />}>{drawer}</WithPane>;
}

const DEVICES = ["phone", "tablet", "desktop"] as const satisfies readonly Device[];
const THEMES = ["light", "dark"] as const;

/** A tablet drawn from the phone glyph, turned on its side (as in the editor's preview bar). */
function TabletIcon(props: SVGProps<SVGSVGElement>) {
  return <Smartphone {...props} className={`${props.className ?? ""} rotate-90`} />;
}
const DEVICE_ICON = { phone: Smartphone, tablet: TabletIcon, desktop: Display } as const;

/**
 * The live preview of the draft Start would create (canvas EditorStart, "Preview"): the starting
 * document is not saved, so marketing holds it for a few minutes behind a frame handle
 * (`mintSitePreviewDocument`, checked like a draft save, never stored) and the site renders it
 * as it renders a draft. Width, light or dark, and the language; the frame follows each change
 * after a short pause. Only staff see it; nothing is public until someone publishes.
 */
function StartPreview({
  doc,
  host,
  side,
}: {
  doc: SiteDocumentV2;
  host: string | null;
  side: Side;
}) {
  const t = useT();
  const [device, setDevice] = useState<Device>("tablet");
  const [theme, setTheme] = useState<(typeof THEMES)[number]>(
    doc.design.mode === "dark" ? "dark" : "light",
  );
  const [langChoice, setLang] = useState<SiteLocale>(doc.defaultLocale);
  const lang = doc.locales.includes(langChoice) ? langChoice : doc.defaultLocale;
  // The document as the frame shows it: the chosen light or dark, settled for a moment first.
  const shown = useMemo(
    () => ({ ...doc, design: { ...doc.design, mode: theme } }) as SiteDocumentV2,
    [doc, theme],
  );
  const [settled, setSettled] = useState(shown);
  useEffect(() => {
    const id = setTimeout(() => setSettled(shown), 600);
    return () => clearTimeout(id);
  }, [shown]);
  const { mutateAsync: mintDocument } = useMintSitePreviewDocument();
  const mint = useCallback(
    (token: string) => mintDocument({ token, document: settled }),
    [mintDocument, settled],
  );
  const home = settled.pages.find((p) => p.path === "/") ?? settled.pages[0];
  const prefix = lang === doc.defaultLocale ? "" : `/${lang}`;
  return (
    <section
      aria-label={t("console.website.start.previewLabel")}
      className="flex min-h-0 min-w-0 flex-1 flex-col border-e border-separator bg-surface-secondary"
    >
      <div className="flex min-h-[52px] shrink-0 flex-wrap items-center gap-2 border-b border-separator px-4 py-2">
        <b className="type-small font-semibold!">{t("console.website.start.preview")}</b>
        <StatusChip icon={Pencil} label={t("console.website.start.previewDraft")} tone="warning" />
        <span className="grow" />
        <EditorSegment<Device>
          ariaLabel={t("console.website.device.label")}
          options={DEVICES.map((id) => ({
            id,
            icon: DEVICE_ICON[id],
            label: null,
            textValue: t.dynamic(`console.website.device.${id}`, id),
          }))}
          value={device}
          onChange={setDevice}
        />
        <EditorSegment<(typeof THEMES)[number]>
          ariaLabel={t("console.website.start.previewTheme")}
          options={THEMES.map((id) => ({
            id,
            label: t.dynamic(`console.website.design.modeName.${id}`, id),
          }))}
          value={theme}
          onChange={setTheme}
        />
        {doc.locales.length > 1 ? (
          <LanguageSwitch
            ariaLabel={t("console.settings.website.language")}
            locales={doc.locales}
            value={lang}
            onChange={(l) => setLang(l as SiteLocale)}
          />
        ) : null}
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-2 p-4">
        <PreviewFrame
          address={host ? `${host}${prefix || "/"}` : null}
          defaultLocale={doc.defaultLocale}
          device={device}
          lang={lang}
          mint={mint}
          origin={side.origin}
          pageName={home ? home.title[lang] || home.title[doc.defaultLocale] || "/" : "/"}
          path="/"
          preview={side.preview}
          savedVersion={0}
          selectedSectionId={null}
          onSelect={() => undefined}
        />
        <p className="type-caption text-center text-muted">
          {t("console.website.start.previewNote")}
        </p>
      </div>
    </section>
  );
}

// --- step 1: the template -------------------------------------------------------------------

function TemplateStep({
  records,
  suggested,
  template,
  templates,
  onTemplate,
  defaultLocale,
  locales,
  host,
  children,
}: {
  defaultLocale: SiteLocale;
  locales: readonly SiteLocale[];
  host: string | null;
  records: Records;
  suggested: string;
  template: string;
  templates: readonly SiteTemplateChoice[];
  onTemplate: (key: string) => void;
  children: ReactNode;
}) {
  const t = useT();
  const { locale: uiLocale } = useI18n();
  const { tenant, branding } = useTenant();
  const { branches, sports } = records.shape;
  const words = (x: SiteText): string =>
    x[uiLocale as SiteLocale] ?? x[defaultLocale] ?? x.en ?? Object.values(x)[0] ?? "";
  const suggestedLayout = templates.find((c) => c.key === suggested)?.layout ?? "one";
  const others = locales.filter((l) => l !== defaultLocale);
  const langName = useLanguageName();
  const list = (xs: string[]) =>
    new Intl.ListFormat(uiLocale, { style: "long", type: "conjunction" }).format(xs);
  return (
    <div className="grid gap-5">
      {defaultLocale === "en" ? (
        <p className="type-small text-muted">{t("console.website.start.intro")}</p>
      ) : (
        // An academy whose site speaks another language first (canvas EditorStart, Dunes).
        <>
          <Notice kind="info">
            {others.length
              ? t("console.website.start.defaultFirst", {
                  language: langName(defaultLocale),
                  others: list(others.map(langName)),
                  count: others.length,
                })
              : t("console.website.start.defaultOnly", { language: langName(defaultLocale) })}
          </Notice>
          <div className="flex items-center gap-3">
            <span
              aria-hidden
              className="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-control border border-separator"
              style={{ background: branding?.color ?? "var(--accent)" }}
            >
              {branding?.logoUrl ? (
                <img alt="" className="max-h-7 max-w-8 object-contain" src={branding.logoUrl} />
              ) : (
                <Shield className="size-5 text-accent-foreground" />
              )}
            </span>
            <span className="grid min-w-0 gap-1">
              <b className="type-small truncate">{branding?.name ?? tenant?.name ?? ""}</b>
              {host ? (
                <span className="type-caption truncate font-mono! text-muted" dir="ltr">
                  {host}
                </span>
              ) : null}
            </span>
          </div>
        </>
      )}
      <div className="grid gap-2">
        <span className="type-small font-medium!" id="start-template">
          {t("console.website.start.templateLabel")}
        </span>
        <span className="type-caption text-muted">
          {t.dynamic(`console.website.start.why.${suggestedLayout}`, "", {
            branches,
            sports,
          })}
        </span>
        <RadioGroup
          aria-labelledby="start-template"
          className="grid w-full grid-cols-1 gap-3 sm:grid-cols-2"
          orientation="horizontal"
          value={template}
          variant="secondary"
          onChange={(v) => {
            const next = templates.find((x) => x.key === v);
            if (next) onTemplate(next.key);
          }}
        >
          {[...templates]
            .sort((a, b) => STARTER_LAYOUTS.indexOf(a.layout) - STARTER_LAYOUTS.indexOf(b.layout))
            .map((c) => {
              const id = c.key;
              const offered = c.offered && starterOffered(c.needs, records.shape);
              const need = c.needs;
              return (
                <Radio key={id} className="mt-0! min-w-0" isDisabled={!offered} value={id}>
                  <Radio.Content className="group flex w-full cursor-pointer flex-col gap-2 rounded-control bg-field-background p-3 shadow-[inset_0_0_0_1px_var(--field-border)] transition-[background-color,box-shadow,transform] data-[disabled=true]:cursor-not-allowed data-[disabled=true]:opacity-50 data-[hovered=true]:bg-surface-secondary data-[pressed=true]:scale-[0.98] data-[selected=true]:bg-accent-soft data-[selected=true]:shadow-[inset_0_0_0_2px_var(--mark)] data-[focus-visible=true]:outline-2 data-[focus-visible=true]:outline-offset-2 data-[focus-visible=true]:outline-focus">
                    <TemplateMini template={c.layout} />
                    <span className="flex min-w-0 items-start gap-2">
                      <Radio.Control className="mt-0.5">
                        <Radio.Indicator />
                      </Radio.Control>
                      <span className="grid min-w-0 flex-1 gap-1">
                        <span className="flex flex-wrap items-center gap-1.5">
                          <b className="type-small leading-tight font-semibold!">{words(c.name)}</b>
                          {id === suggested && offered ? (
                            <StatusChip
                              icon={CircleCheck}
                              label={t("console.website.start.suggested")}
                              tone="success"
                            />
                          ) : null}
                        </span>
                        <span className="type-caption text-muted">
                          {offered || !need
                            ? words(c.description)
                            : t.dynamic(`console.website.start.needs.${need.what}`, "", {
                                count: need.min,
                              })}
                        </span>
                        <TemplateLanguages choice={c} locales={locales} />
                      </span>
                    </span>
                  </Radio.Content>
                </Radio>
              );
            })}
        </RadioGroup>
      </div>
      {children}
    </div>
  );
}

/**
 * "Languages ready" on a template card: in how many of the fifteen languages the template's name,
 * description and words are all written (the domain's `starterReadiness`), and which of the
 * academy's own languages it has no words for yet: those start in the default language's words.
 */
function TemplateLanguages({
  choice,
  locales,
}: {
  choice: SiteTemplateChoice;
  locales: readonly SiteLocale[];
}) {
  const t = useT();
  const name = useLanguageName();
  const r = useMemo(
    () =>
      starterReadiness({ name: choice.name, description: choice.description, words: choice.words }),
    [choice],
  );
  const ready = SITE_LOCALES.filter((l) => r.gaps[l].length === 0);
  const notYet = locales.filter((l) => r.gaps[l].length > 0);
  return (
    <span className="mt-0.5 flex flex-wrap items-center gap-1.5">
      <StatusChip
        icon={Globe}
        label={t("console.website.start.languagesReady", {
          count: ready.length,
          total: SITE_LOCALES.length,
        })}
        tone={notYet.length ? "default" : "success"}
      />
      {notYet.length ? (
        <StatusChip
          icon={TriangleExclamation}
          label={t("console.website.start.languagesNotYet", {
            names: notYet.map(name).join(", "),
          })}
          tone="warning"
        />
      ) : null}
    </span>
  );
}

/**
 * The template's wireframe (decorative; canvas `w6-mini`): bars for one page, three marked
 * blocks for a page per branch, four tiles with one picked for sports, a full grid for Full.
 */
function TemplateMini({ template }: { template: StarterLayout }) {
  const bar = "block h-1 shrink-0 rounded-control bg-surface-tertiary";
  const top = "block h-1 w-[46%] shrink-0 rounded-control bg-muted/55";
  const tile = "block h-[11px] rounded-control bg-surface shadow-[inset_0_0_0_1px_var(--border)]";
  return (
    <span
      aria-hidden
      className="flex h-14 w-full flex-col gap-[5px] overflow-hidden rounded-surface bg-background p-2 shadow-[inset_0_0_0_1px_var(--border)]"
    >
      {template === "one" ? (
        <>
          <i className={top} />
          <i className={bar} />
          <i className={bar} />
          <i className={clsx(bar, "w-3/5")} />
          <i className={bar} />
        </>
      ) : template === "branches" ? (
        <>
          <i className={top} />
          <span className="grid grid-cols-3 gap-1">
            {[0, 1, 2].map((i) => (
              <b key={i} className="block h-[11px] rounded-control bg-mark" />
            ))}
          </span>
          <i className={clsx(bar, "w-3/5")} />
        </>
      ) : template === "sports" ? (
        <>
          <i className={top} />
          <span className="grid grid-cols-4 gap-1">
            {[0, 1, 2, 3].map((i) => (
              <b
                key={i}
                className={clsx(tile, i === 1 && "shadow-[inset_0_0_0_1.5px_var(--mark)]")}
              />
            ))}
          </span>
          <i className={clsx(bar, "w-3/5")} />
        </>
      ) : (
        <>
          <span className="grid grid-cols-4 gap-1">
            {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
              <b key={i} className={tile} />
            ))}
          </span>
          <i className={clsx(bar, "w-3/5")} />
        </>
      )}
    </span>
  );
}

/** "Pages it creates": the template's pages, live ones marked, then the count of 20. */
function PagesList({
  doc,
  pages,
}: {
  doc: SiteDocumentV2;
  pages: { rows: StartPageRow[]; count: number };
}) {
  const t = useT();
  const { locale } = useI18n();
  const lang: SiteLocale =
    (["en", "ar", "ru"] as const).find((l) => l === locale) ?? doc.defaultLocale;
  const title = (id: string) => {
    const p = doc.pages.find((x) => x.id === id);
    return p ? p.title[lang] || p.title[doc.defaultLocale] || p.path : id;
  };
  const icon = (path: string) =>
    path === "/"
      ? House
      : path.startsWith("/branches")
        ? MapPin
        : path === "/timetable"
          ? Clock
          : path === "/trial"
            ? Calendar
            : path === "/contact"
              ? Comments
              : path === "/coaches"
                ? Persons
                : ListUl;
  const live = (
    <StatusChip icon={Thunderbolt} label={t("console.website.start.liveData")} tone="accent" />
  );
  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="type-small font-medium!">{t("console.website.start.pagesTitle")}</span>
        <span className="type-caption text-muted">
          {t("console.website.start.pagesCount", { count: pages.count, max: 20 })}
        </span>
      </div>
      <ul className="grid rounded-surface border border-separator bg-surface">
        {pages.rows.map((r, i) => {
          const Icon =
            r.type === "page" ? icon(r.path) : r.type === "branchPages" ? MapPin : Shield;
          return (
            <li
              key={i}
              className="flex min-h-10 items-center gap-2.5 border-separator px-3 py-2 not-first:border-t"
            >
              <Icon aria-hidden className="size-4 shrink-0 text-muted" />
              <b className="type-small min-w-0 flex-1 truncate">
                {r.type === "page"
                  ? r.path === "/" && doc.pages.find((p) => p.path === "/")!.sections.length > 4
                    ? t("console.website.start.homeEvery")
                    : title(r.pageId)
                  : r.type === "branchPages"
                    ? t("console.website.start.branchPages", { count: r.count })
                    : t("console.website.start.policies")}
              </b>
              {r.type === "page" && r.live ? live : null}
              {r.type === "branchPages" ? live : null}
              <span className="type-caption shrink-0 font-mono! text-muted" dir="ltr">
                {r.type === "page"
                  ? r.path
                  : r.type === "branchPages"
                    ? "/branches/…"
                    : t("console.website.start.policyPages", { count: r.count })}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** A preset's look in miniature (decorative): Bold's brand band, Clean's thin rule, Night's dark page. */
function PresetMini({ preset }: { preset: SitePreset }) {
  const night = preset === "night";
  return (
    <span
      aria-hidden
      className={clsx(
        "flex h-12 w-full flex-col gap-1 overflow-hidden p-1.5",
        night ? "bg-foreground" : "bg-surface",
      )}
    >
      {preset === "bold" ? (
        <span className="flex h-5 shrink-0 items-end gap-1 rounded-control bg-accent p-1">
          <i className="block h-1.5 w-1/2 -skew-x-12 rounded-control bg-accent-foreground/80" />
        </span>
      ) : (
        <i
          className={clsx(
            "block h-1.5 w-1/2 shrink-0 rounded-control",
            night ? "bg-surface/70" : "bg-foreground/70",
          )}
        />
      )}
      {preset === "clean" ? <i className="block h-0.5 w-1/4 shrink-0 bg-accent" /> : null}
      <i
        className={clsx("block h-1 w-3/4 rounded-control", night ? "bg-surface/40" : "bg-muted/40")}
      />
      <i
        className={clsx("block h-2 w-1/3 rounded-control", night ? "bg-accent/80" : "bg-accent")}
      />
    </span>
  );
}

// --- step 3: from your records ----------------------------------------------------------------

function RecordsStep({
  records,
  count,
  hasBranchPages,
  host,
  slug,
  locales,
  defaultLocale,
  refusal,
}: {
  refusal: string | null;
  records: Records;
  count: number;
  hasBranchPages: boolean;
  host: string | null;
  slug: string;
  locales: readonly SiteLocale[];
  defaultLocale: SiteLocale;
}) {
  const t = useT();
  const { locale: uiLocale } = useI18n();
  const { branding } = useTenant();
  const price = useOwnDomainPrice();
  const list = (xs: string[]) =>
    new Intl.ListFormat(uiLocale, { style: "long", type: "conjunction" }).format(xs);
  const unpinned = records.branches.filter((b) => !b.hasLocation);
  const others = locales.filter((l) => l !== defaultLocale);
  const off = SITE_CORE_LOCALES.filter((l) => !locales.includes(l));
  const langName = useLanguageName();
  const ready = (
    <StatusChip icon={CircleCheck} label={t("console.website.start.ready")} tone="success" />
  );
  const liveData = (
    <StatusChip icon={Thunderbolt} label={t("console.website.start.liveData")} tone="accent" />
  );
  const check = (n: number) => (
    <StatusChip
      icon={TriangleExclamation}
      label={t("console.website.start.check", { count: n })}
      tone="warning"
    />
  );
  const contactMissing = !records.email || !records.phone;
  const rows: { icon: typeof Globe; title: string; line: string; chip: ReactNode }[] = [
    {
      icon: Palette,
      title: t("console.website.start.rec.brand"),
      line: t("console.website.start.rec.brandLine"),
      chip: branding ? ready : check(1),
    },
    {
      icon: MapPin,
      title: t("console.website.start.rec.branches", { count: records.branches.length }),
      line: [
        hasBranchPages
          ? t("console.website.start.rec.branchesPages")
          : t("console.website.start.rec.branchesHome"),
        unpinned.length
          ? t("console.website.start.rec.noPin", {
              count: unpinned.length,
              names: list(unpinned.map((b) => b.name)),
            })
          : "",
      ]
        .filter(Boolean)
        .join(" "),
      chip: unpinned.length ? check(unpinned.length) : ready,
    },
    {
      icon: ListUl,
      title: t("console.website.start.rec.programmes"),
      line: t("console.website.start.rec.programmesLine", {
        count: records.programmes,
        floor: SITE_GROUP_FLOOR,
      }),
      chip: (
        <StatusChip
          icon={CircleInfo}
          label={t("console.website.start.rec.chosen", { count: records.programmes })}
          tone="default"
        />
      ),
    },
    {
      icon: Clock,
      title: t("console.website.start.rec.timetable"),
      line: t("console.website.start.rec.timetableLine"),
      chip: liveData,
    },
    {
      icon: Calendar,
      title: t("console.website.start.rec.trials"),
      line: t("console.website.start.rec.trialsLine", { count: records.trials }),
      chip: liveData,
    },
    {
      icon: Comments,
      title: t("console.website.start.rec.contact"),
      line: contactMissing
        ? t("console.website.start.rec.contactMissing")
        : t("console.website.start.rec.contactLine", {
            email: records.email!,
            phone: records.phone!,
          }),
      chip: contactMissing ? check(1) : ready,
    },
    {
      icon: Globe,
      title: t("console.website.start.rec.languages"),
      line: [
        others.length
          ? t("console.website.start.rec.langWith", {
              first: langName(defaultLocale),
              others: list(others.map(langName)),
            })
          : t("console.website.start.rec.langOnly", { first: langName(defaultLocale) }),
        off.length
          ? t("console.website.start.rec.langOff", {
              count: off.length,
              names: list(off.map(langName)),
            })
          : "",
      ]
        .filter(Boolean)
        .join(" "),
      chip: ready,
    },
  ];
  const example = `www.${slug}.example`;
  return (
    <div className="grid gap-4">
      {refusal ? (
        <Notice kind="danger" title={t("console.website.start.cantCreate")}>
          {refusal}
        </Notice>
      ) : null}
      <Notice kind="info">{t("console.website.start.createsNotice", { count })}</Notice>
      <p className="type-small text-muted">{t("console.website.start.recordsIntro")}</p>
      <ul className="grid rounded-surface border border-separator bg-surface">
        {rows.map((r) => (
          <li
            key={r.title}
            className="flex items-start gap-3 border-separator px-3 py-2.5 not-first:border-t"
          >
            <r.icon aria-hidden className="mt-0.5 size-4 shrink-0 text-muted" />
            <span className="grid min-w-0 flex-1 gap-1">
              <b className="type-small">{r.title}</b>
              <span className="type-caption text-muted">{r.line}</span>
            </span>
            <span className="shrink-0">{r.chip}</span>
          </li>
        ))}
      </ul>
      <div className="grid gap-2 rounded-surface border border-separator bg-surface p-4">
        <span className="flex flex-wrap items-center gap-2">
          <span className="type-small break-all font-mono!" dir="ltr">
            {host ?? t("console.website.settings.noDomain")}
          </span>
          <StatusChip icon={CircleCheck} label={t("console.website.start.free")} tone="success" />
        </span>
        <span className="type-caption text-muted">
          {t("console.website.start.addressLine")}{" "}
          {price
            ? t("console.website.start.ownDomainPrice", { example, price })
            : t("console.website.start.ownDomainInApps", { example })}
        </span>
      </div>
    </div>
  );
}
