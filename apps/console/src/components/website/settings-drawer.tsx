import type { SiteEditorV2View } from "@academorix/api";
import { useAcademyAddOns, useCustomDomains } from "@academorix/api/react";
import {
  SITE_GENERATED_KINDS,
  SITE_LIMITS,
  SITE_CORE_LOCALES,
  SITE_LOCALES,
  formatMoney,
  siteGeneratedOn,
  type SiteDocumentV2,
  type SiteGeneratedKind,
  type SiteLocale,
  type SiteSeo,
} from "@academorix/domain";
import { useTenant } from "@academorix/tenancy";
import {
  ChevronDown,
  ChevronUp,
  CircleCheck,
  Clock,
  Globe,
  Lock,
  Plus,
  TriangleExclamation,
} from "@gravity-ui/icons";
import { Button, Chip } from "@heroui/react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { useNavigate } from "react-router";

import { OverlaySheet } from "@/components/dashboard/drawer";
import { formatDate } from "@/components/dashboard/format";
import { EnumCombobox } from "@/components/dashboard/pickers";
import { Notice, StatusChip } from "@/components/platform";
import { ArrowLink } from "@/components/platform/arrow-link";
import { useI18n, useT } from "@/lib/i18n";

import { useDrawerWidth } from "./drawer-width";
import { BetaConfirm } from "./beta-confirm";
import { EditorDrawer, EditorSegment } from "./editor-bits";
import { AppSettings } from "./editor-app";
import { LangText, NATIVE_LANGUAGE, PlainText, Toggle, dirOf, type LangProps } from "./fields";
import { ShareImageField } from "./panel-pictures";
import { BetaTag, LanguageAdd, useLanguageName } from "./language-switch";
import { inCatalogueOrder, isBetaLanguage, languageInfo, needsBetaConfirm } from "./languages.ts";
import { missingFieldsLine } from "./publish-languages";
import { useGoingBack } from "./going-back";
import { GoogleVerificationField } from "./google-verification-field";
import { chosenCount, missingByPlace, missingTranslations, pageAtPath } from "./publish-model";
import { useOwnDomainLine, usePlaceName } from "./publish-words";

/*
 * The editor's Website settings (canvas EditorSettings, EditorDomain's address row; plan §3): one
 * drawer over the scrim with "The whole site" / "One page" at the top ("Saved as you go ·
 * published with the website"), a jump list beside the body on wide screens, then
 *   Search and sharing  search title and description with how it looks in search, the sharing
 *                       image (the logo on the brand colour until one is added), hide from search;
 *                       the academy's name is the brand's (a link there, never a second place)
 *   Languages           a switch per language (the default always on), "Missing in Arabic: N"
 *                       with the texts one press away, the default language
 *   Address             the free address on <slug>.sites.academorix.com, the academy's own
 *                       website domains, and the Own domain add-on line from the price book
 *   App                 which app the site promotes and where (canvas EditorApp, editor-app.tsx)
 *   Generated pages     the switches of the document's `generated` block
 *   Words and policies  the academy's own words for the fixed list (Words) and its policies, the
 *                       trial and VAT words (Policies), each in its own drawer
 *   Going back          take the website offline; back to the classic site (both confirmed, both
 *                       with a fresh second factor)
 * One page: which page, its search title and description, sharing image, hide from search.
 */

type Mode = "site" | "page";
type Jump = "seo" | "languages" | "address" | "app" | "generated" | "wording" | "back";
const JUMPS: readonly Jump[] = [
  "seo",
  "languages",
  "address",
  "app",
  "generated",
  "wording",
  "back",
];

export function SettingsDrawer({
  isOpen,
  onOpenChange,
  doc,
  view,
  edit,
  siteHost,
  onReverted,
  onBeforeRevert,
  onGoToSection,
  onOpenWords,
  onOpenPolicies,
  ...lp
}: LangProps & {
  /** Close the settings and select a section (App: "Open in Pages"). */
  onGoToSection?: (id: string) => void;
  /** Open the Words and Policies drawers (canvas EditorWords, SitePolicies). */
  onOpenWords?: () => void;
  onOpenPolicies?: () => void;
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  doc: SiteDocumentV2;
  view: SiteEditorV2View;
  edit: (f: (d: SiteDocumentV2) => SiteDocumentV2, key?: string) => void;
  /** The academy's own site host (`<slug>.<sites apex>`), when this console knows it. */
  siteHost: string | null;
  /** The classic site is back: the editor reloads its draft. */
  onReverted: () => void;
  /** Before the classic site replaces the draft: stop autosaving; resolves with "resume". */
  onBeforeRevert?: () => Promise<() => void>;
}) {
  const t = useT();
  const [mode, setMode] = useState<Mode>("site");
  const [pageId, setPageId] = useState(doc.pages[0]?.id ?? null);
  const page = doc.pages.find((p) => p.id === pageId) ?? doc.pages[0] ?? null;
  const setSeo = (seo: SiteSeo) => edit((d) => ({ ...d, seo }), "settings:seo");
  const setPageSeo = (id: string, seo: SiteSeo) =>
    edit(
      (d) => ({ ...d, pages: d.pages.map((p) => (p.id === id ? { ...p, seo } : p)) }),
      `settings:seo:${id}`,
    );

  const width = useDrawerWidth("settings", "standard", "wide");
  return (
    <OverlaySheet
      ariaLabel={t("console.website.settings.title")}
      isOpen={isOpen}
      size={width.size}
      onOpenChange={onOpenChange}
    >
      <EditorDrawer
        hideCancel
        bodyClassName={mode === "site" ? "p-0" : "px-6 py-5"}
        headerActions={width.button}
        title={t("console.website.settings.title")}
        toolbar={
          <div className="flex flex-wrap items-center gap-3">
            <EditorSegment<Mode>
              ariaLabel={t("console.website.settings.for")}
              options={[
                { id: "site", label: t("console.website.settings.site") },
                { id: "page", label: t("console.website.settings.page") },
              ]}
              value={mode}
              onChange={setMode}
            />
            <span className="ms-auto type-caption font-medium! text-muted">
              {t("console.website.settings.savedAsYouGo")}
            </span>
          </div>
        }
      >
        {mode === "site" ? (
          <WholeSite
            {...lp}
            doc={doc}
            edit={edit}
            setSeo={setSeo}
            siteHost={siteHost}
            view={view}
            onBeforeRevert={onBeforeRevert}
            onGoToSection={onGoToSection}
            onOpenPolicies={onOpenPolicies}
            onOpenWords={onOpenWords}
            onReverted={onReverted}
          />
        ) : page ? (
          <div className="grid gap-4">
            <EnumCombobox
              label={t("console.website.settings.whichPage")}
              options={doc.pages.map((p) => ({
                id: p.id,
                label: `${p.title[lp.lang] || p.title[lp.defaultLocale] || p.path} · ${p.path}`,
              }))}
              value={page.id}
              onChange={(id) => id && setPageId(id)}
            />
            <SeoFields {...lp} seo={page.seo ?? {}} onChange={(seo) => setPageSeo(page.id, seo)} />
          </div>
        ) : null}
      </EditorDrawer>
    </OverlaySheet>
  );
}

/** The whole site: the jump list beside the five parts. */
function WholeSite({
  doc,
  view,
  edit,
  setSeo,
  siteHost,
  onReverted,
  onBeforeRevert,
  onGoToSection,
  onOpenWords,
  onOpenPolicies,
  ...lp
}: LangProps & {
  onGoToSection?: (id: string) => void;
  onOpenWords?: () => void;
  onOpenPolicies?: () => void;
  doc: SiteDocumentV2;
  view: SiteEditorV2View;
  edit: (f: (d: SiteDocumentV2) => SiteDocumentV2, key?: string) => void;
  setSeo: (seo: SiteSeo) => void;
  siteHost: string | null;
  onReverted: () => void;
  onBeforeRevert?: () => Promise<() => void>;
}) {
  const t = useT();
  const base = useId();
  const refs = useRef<Partial<Record<Jump, HTMLElement | null>>>({});
  const [current, setCurrent] = useState<Jump>("seo");

  // The jump list marks the part in view (the first one whose heading crossed the top third).
  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(
      (entries) => {
        const seen = entries.filter((e) => e.isIntersecting);
        if (seen.length) setCurrent(seen[0]!.target.getAttribute("data-jump") as Jump);
      },
      { rootMargin: "0px 0px -66% 0px" },
    );
    for (const j of JUMPS) {
      const el = refs.current[j];
      if (el) io.observe(el);
    }
    return () => io.disconnect();
  }, []);

  const part = (j: Jump, title: string, children: ReactNode) => (
    <section
      ref={(el) => {
        refs.current[j] = el;
      }}
      aria-labelledby={`${base}-${j}`}
      className="grid scroll-mt-4 grid-cols-[minmax(0,1fr)] gap-3"
      data-jump={j}
    >
      <h3 className="type-small font-semibold!" id={`${base}-${j}`}>
        {title}
      </h3>
      {children}
    </section>
  );

  return (
    <div className="grid min-h-full w-full min-w-0 grid-cols-[176px_minmax(0,1fr)] max-md:grid-cols-1">
      <div className="border-e border-separator max-md:hidden">
        <nav
          aria-label={t("console.website.settings.jump")}
          className="sticky top-0 flex flex-col gap-1 p-1.5"
        >
          {JUMPS.map((j) => (
            <Button
              key={j}
              aria-current={current === j ? "true" : undefined}
              className="h-auto min-h-8 justify-start rounded-control px-2.5 py-1 text-start type-small leading-snug font-normal! text-muted relative before:absolute before:inset-y-1.5 before:start-0 before:w-0.75 before:rounded-control data-[current=true]:bg-accent-soft data-[current=true]:font-semibold data-[current=true]:text-foreground data-[current=true]:before:bg-accent"
              data-current={current === j}
              size="sm"
              variant="ghost"
              onPress={() => {
                setCurrent(j);
                refs.current[j]?.scrollIntoView({
                  behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
                    ? "auto"
                    : "smooth",
                  block: "start",
                });
                refs.current[j]?.querySelector<HTMLElement>("h3")?.focus({ preventScroll: true });
              }}
            >
              {t.dynamic(`console.website.settings.jumpTo.${j}`, j)}
            </Button>
          ))}
        </nav>
      </div>
      <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] content-start gap-8 px-6 py-5">
        {part(
          "seo",
          t("console.settings.website.seo"),
          <SeoFields {...lp} site seo={doc.seo} siteHost={siteHost} onChange={setSeo} />,
        )}
        {part(
          "languages",
          t("console.website.settings.languages"),
          <Languages {...lp} doc={doc} edit={edit} />,
        )}
        {part(
          "address",
          t("console.website.settings.domain"),
          <Address siteHost={siteHost} view={view} />,
        )}
        {part(
          "app",
          t("console.website.app.title"),
          <AppSettings
            doc={doc}
            edit={edit}
            lang={lp.lang}
            siteHost={siteHost}
            view={view}
            onGoToSection={onGoToSection}
          />,
        )}
        {part(
          "generated",
          t("console.website.settings.generated"),
          <Generated doc={doc} edit={edit} />,
        )}
        {part(
          "wording",
          t("console.website.settings.wording"),
          <div className="grid gap-3 rounded-surface border border-separator bg-surface p-4">
            <div className="flex items-start gap-3">
              <span className="grid min-w-0 flex-1 gap-1">
                <b className="type-small">{t("console.website.words.title")}</b>
                <span className="type-caption text-muted">
                  {t("console.website.settings.wordsHelp")}
                </span>
              </span>
              <Button size="sm" variant="secondary" onPress={onOpenWords}>
                {t("console.website.settings.openPart")}
              </Button>
            </div>
            <hr className="border-separator" />
            <div className="flex items-start gap-3">
              <span className="grid min-w-0 flex-1 gap-1">
                <b className="type-small">{t("console.website.policies.title")}</b>
                <span className="type-caption text-muted">
                  {t("console.website.settings.policiesHelp")}
                </span>
              </span>
              <Button size="sm" variant="secondary" onPress={onOpenPolicies}>
                {t("console.website.settings.openPart")}
              </Button>
            </div>
          </div>,
        )}
        {part(
          "back",
          t("console.website.settings.danger"),
          <GoingBack
            siteHost={siteHost}
            view={view}
            onBeforeRevert={onBeforeRevert}
            onReverted={onReverted}
          />,
        )}
      </div>
    </div>
  );
}

/** Search title and description, how it looks in search, the sharing image, hide from search. */
function SeoFields({
  seo,
  onChange,
  site,
  siteHost,
  ...lp
}: LangProps & {
  seo: SiteSeo;
  onChange: (s: SiteSeo) => void;
  site?: boolean;
  siteHost?: string | null;
}) {
  const t = useT();
  const { branding, tenant } = useTenant();
  const [changing, setChanging] = useState(false);
  const academy = branding?.name ?? tenant?.name ?? "";
  const title = seo.title?.[lp.lang] || seo.title?.[lp.defaultLocale] || academy;
  const description = seo.description?.[lp.lang] || seo.description?.[lp.defaultLocale] || "";
  const host = siteHost ? `${siteHost}${lp.lang === lp.defaultLocale ? "" : `/${lp.lang}`}` : null;
  const ownImage = !!(seo.ogImageKey || seo.ogImage);
  // The picker first (one of the website's own pictures, nobody in it), then the address as the
  // fallback for sites that already use one.
  const image = (
    <div className="grid gap-4">
      <ShareImageField
        crumb={t("console.settings.website.ogImage")}
        defaultLocale={lp.defaultLocale}
        help={t("console.website.settings.ogImagePickHelp")}
        label={t("console.settings.website.ogImage")}
        lang={lp.lang}
        value={seo.ogImageKey}
        onChange={(ogImageKey) => onChange({ ...seo, ogImageKey })}
      />
      <PlainText
        help={t("console.settings.website.ogImageHelp")}
        inputMode="url"
        label={t("console.website.settings.ogImagePaste")}
        maxLength={SITE_LIMITS.url}
        value={seo.ogImage ?? ""}
        onChange={(v) => onChange({ ...seo, ogImage: v.trim() || null })}
      />
    </div>
  );
  return (
    <div className="grid gap-4">
      <LangText
        {...lp}
        help={site ? t("console.website.settings.siteTitleHelp") : undefined}
        label={
          site ? t("console.settings.website.seoTitle") : t("console.website.settings.pageTitle")
        }
        maxLength={SITE_LIMITS.title}
        value={seo.title}
        onChange={(v) => onChange({ ...seo, title: v })}
      />
      <LangText
        {...lp}
        multiline
        label={t("console.settings.website.seoDescription")}
        maxLength={SITE_LIMITS.seoDescription}
        value={seo.description}
        onChange={(v) => onChange({ ...seo, description: v })}
      />
      {site ? (
        <>
          <div className="grid gap-1.5">
            <span className="type-small font-medium!">
              {t("console.website.settings.inSearch")}
            </span>
            <div
              aria-label={t("console.website.settings.inSearchLabel")}
              className="grid gap-1 rounded-surface border border-separator bg-surface p-3"
              dir={dirOf(lp.lang)}
              lang={lp.lang}
              role="group"
            >
              {host ? (
                <span className="type-caption break-all text-muted" dir="ltr">
                  {host}
                </span>
              ) : null}
              <span className="type-body text-link">{title}</span>
              {description ? <span className="type-small text-muted">{description}</span> : null}
            </div>
            <p className="type-caption text-muted">
              {t("console.website.settings.nameFromBrand")}{" "}
              <ArrowLink size="caption" to="/settings/branding">
                {t("console.website.settings.nameInBrand")}
              </ArrowLink>
            </p>
          </div>
          <div className="grid gap-1.5">
            <span className="type-small font-medium!">{t("console.settings.website.ogImage")}</span>
            <div className="flex items-center gap-3">
              <span
                aria-hidden
                className="flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-control border border-separator"
                style={{ background: branding?.color ?? "var(--accent)" }}
              >
                {branding?.logoUrl && !ownImage ? (
                  <img alt="" className="max-h-9 max-w-10 object-contain" src={branding.logoUrl} />
                ) : (
                  <Globe className="size-6 text-accent-foreground" />
                )}
              </span>
              <span className="grid min-w-0 flex-1 gap-1">
                <span className="type-small">
                  {ownImage
                    ? t("console.website.settings.ownImage")
                    : t("console.website.settings.logoImage")}
                </span>
                <span className="type-caption break-all text-muted">
                  {seo.ogImageKey
                    ? t("console.website.settings.ogImageFromPictures")
                    : (seo.ogImage ?? t("console.website.settings.logoImageHelp"))}
                </span>
              </span>
              <Button size="sm" variant="secondary" onPress={() => setChanging((v) => !v)}>
                {t("console.website.settings.changeImage")}
              </Button>
            </div>
            {changing || ownImage ? image : null}
          </div>
        </>
      ) : (
        image
      )}
      <Toggle
        help={site ? t("console.website.settings.noIndexSiteHelp") : undefined}
        isSelected={!!seo.noIndex}
        label={
          site
            ? t("console.settings.website.noIndexSite")
            : t("console.settings.website.noIndexPage")
        }
        onChange={(noIndex) => onChange({ ...seo, noIndex })}
      />
      {site ? (
        <GoogleVerificationField
          value={seo.googleVerification}
          onChange={(googleVerification) => {
            const { googleVerification: _gone, ...rest } = seo;
            onChange(googleVerification ? { ...rest, googleVerification } : rest);
          }}
        />
      ) : null}
    </div>
  );
}

/**
 * Which languages the site is published in, what is not translated yet, and the default. The
 * three languages that ship today always have a row (the board's); the twelve Beta languages
 * appear once they are on, and "Add a language" offers every language not shown (own script,
 * searchable, Beta chip). The first Beta language an academy turns on asks one honest question.
 */
function Languages({
  doc,
  edit,
  lang,
}: LangProps & {
  doc: SiteDocumentV2;
  edit: (f: (d: SiteDocumentV2) => SiteDocumentV2, key?: string) => void;
}) {
  const t = useT();
  const name = useLanguageName();
  const [asking, setAsking] = useState<SiteLocale | null>(null);
  const setOn = (l: SiteLocale, on: boolean) =>
    edit((d) => ({
      ...d,
      // Kept in the catalogue's order, so the site's language list never reshuffles.
      locales: SITE_LOCALES.filter((x) => (x === l ? on : d.locales.includes(x))),
      // The academy's one confirmation is written on the draft (`betaConfirmed`, never public): a
      // Beta language turned on afterwards is covered by it, and turning one off keeps the record.
      ...(on && isBetaLanguage(l)
        ? {
            betaConfirmed: inCatalogueOrder([
              ...new Set<SiteLocale>([...(d.betaConfirmed ?? []), l]),
            ]),
          }
        : {}),
    }));
  /** Turning a language on; a first Beta language waits for the confirmation. */
  const turnOn = (l: SiteLocale) => {
    if (needsBetaConfirm(doc.betaConfirmed ?? [], l)) setAsking(l);
    else setOn(l, true);
  };
  // The three that ship today first (the board's rows), then the Beta languages that are on.
  const shown = [
    ...SITE_CORE_LOCALES,
    ...SITE_LOCALES.filter((l) => !SHIPPED.has(l) && doc.locales.includes(l)),
  ];
  const available = SITE_LOCALES.filter((l) => !shown.includes(l));
  return (
    <div className="grid gap-4">
      <p className="type-small text-muted">{t("console.website.settings.languagesHelp")}</p>
      <ul className="grid gap-3 rounded-surface border border-separator bg-surface p-4">
        {shown.map((l) => (
          <LanguageRow
            key={l}
            doc={doc}
            isDefault={l === doc.defaultLocale}
            isOn={doc.locales.includes(l)}
            lang={lang}
            locale={l}
            name={name}
            onChange={(on) => (on ? turnOn(l) : setOn(l, false))}
          />
        ))}
      </ul>
      {available.length ? (
        <LanguageAdd
          available={available}
          label={t("console.website.settings.addLanguage")}
          placeholder={t("console.website.settings.addLanguage")}
          onAdd={(l) => turnOn(l as SiteLocale)}
        />
      ) : null}
      <EnumCombobox
        label={t("console.website.settings.defaultLanguage")}
        options={doc.locales.map((id) => ({ id, label: NATIVE_LANGUAGE[id] }))}
        value={doc.defaultLocale}
        onChange={(id) => {
          const next = doc.locales.find((l) => l === id);
          if (next) edit((d) => ({ ...d, defaultLocale: next }));
        }}
      />
      <BetaConfirm
        languages={asking ? [asking] : []}
        open={asking !== null}
        onConfirm={() => {
          if (asking) setOn(asking, true);
          setAsking(null);
        }}
        onOpenChange={(open) => {
          if (!open) setAsking(null);
        }}
      />
    </div>
  );
}

/** The languages that ship today: always listed, on or off. */
const SHIPPED: ReadonlySet<string> = new Set(SITE_CORE_LOCALES);

function LanguageRow({
  doc,
  locale,
  isDefault,
  isOn,
  lang,
  name,
  onChange,
}: {
  doc: SiteDocumentV2;
  locale: SiteLocale;
  isDefault: boolean;
  isOn: boolean;
  lang: SiteLocale;
  name: (l: SiteLocale) => string;
  onChange: (on: boolean) => void;
}) {
  const t = useT();
  const listId = useId();
  const [open, setOpen] = useState(false);
  const placeName = usePlaceName(doc, null, lang);
  const { locale: uiLocale } = useI18n();
  const missing = isOn && !isDefault ? missingTranslations(doc, locale) : [];
  const info = languageInfo(locale);
  const about = t(
    info.dir === "rtl"
      ? "console.website.settings.langAboutRtl"
      : "console.website.settings.langAboutLtr",
    { language: name(locale) },
  );
  const help = isDefault
    ? t("console.website.settings.langDefault")
    : `${about} ${
        isOn
          ? t("console.website.settings.langFallback", { fallback: name(doc.defaultLocale) })
          : t("console.website.settings.langOff", { language: name(locale) })
      }`;
  return (
    <li className="grid gap-2">
      <Toggle
        help={help}
        isDisabled={isDefault}
        isSelected={isOn}
        label={
          <span className="inline-flex items-center gap-2">
            <span dir={info.dir} lang={info.code}>
              {info.native}
            </span>
            <BetaTag code={locale} />
          </span>
        }
        onChange={onChange}
      />
      {isDefault ? (
        <span className="-mt-1">
          <Chip size="sm" variant="soft">
            <Chip.Label>{t("console.website.settings.defaultTag")}</Chip.Label>
          </Chip>
        </span>
      ) : null}
      {isOn && !isDefault && !missing.length ? (
        <span className="-mt-1">
          <StatusChip
            icon={CircleCheck}
            label={t("console.website.publish.languages.ready")}
            tone="success"
          />
        </span>
      ) : null}
      {missing.length ? (
        <div className="grid gap-2">
          <span className="flex flex-wrap items-center gap-2">
            <StatusChip
              icon={TriangleExclamation}
              label={t("console.website.settings.missingIn", {
                language: name(locale),
                count: missing.length,
              })}
              tone="warning"
            />
            <Button
              aria-controls={listId}
              aria-expanded={open}
              size="sm"
              variant="ghost"
              onPress={() => setOpen((v) => !v)}
            >
              {open
                ? t("console.website.publish.untranslated.hide")
                : t("console.website.publish.untranslated.show")}
              {open ? <ChevronUp aria-hidden /> : <ChevronDown aria-hidden />}
            </Button>
          </span>
          {open ? (
            <ul className="grid gap-1 ps-1" id={listId}>
              {missingByPlace(missing).map((g, i) => (
                <li key={i} className="type-small">
                  <span className="font-semibold">{placeName(g.place)}</span>
                  {": "}
                  {missingFieldsLine(
                    g.fields,
                    (f) => t.dynamic(`console.website.publish.field.${f}`, f),
                    uiLocale,
                  )}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}

/** The site's address: the free one, the academy's own domains, and the Own domain add-on line. */
function Address({ siteHost, view }: { siteHost: string | null; view: SiteEditorV2View }) {
  const t = useT();
  const navigate = useNavigate();
  const { tenant } = useTenant();
  const domains = useCustomDomains();
  const website = (domains.data?.domains ?? []).filter((d) => d.purpose === "website");
  const line = useOwnDomainLine();
  // The Own domain add-on as tenancy keeps it (EditorDomain "active since 2 Nov 2026").
  const addOns = useAcademyAddOns();
  const ownDomain = addOns.data?.addOns.find((a) => a.id === "own_domain");
  const example = `www.${tenant?.slug ?? "academy"}.example`;
  // The row says since when the add-on runs (EditorDomain); the price, when not yet running, is
  // its own note under the list (the board's info line), read from the price book.
  const running = ownDomain?.active || website.length > 0;
  const since =
    ownDomain?.active && ownDomain.since
      ? t("console.website.settings.addOnActiveSince", { date: formatDate(ownDomain.since) })
      : running
        ? t("console.website.settings.addOnActive")
        : null;
  const priceNote =
    line.kind === "price"
      ? t(
          line.everyPlan
            ? "console.website.settings.addOnNoteEveryPlan"
            : "console.website.settings.addOnNote",
          { price: formatMoney({ amountMinor: line.amountMinor, currency: line.currency }) },
        )
      : line.kind === "included"
        ? t("console.website.settings.addOnIncluded")
        : t("console.website.settings.addOnInApps");
  const row = "flex items-start gap-3 py-3 first:pt-0 last:pb-0";
  return (
    <div className="grid gap-3">
      <ul className="grid divide-y divide-separator rounded-surface border border-separator bg-surface p-4">
        <li className={row}>
          <Lock aria-hidden className="mt-0.5 size-4 shrink-0 text-muted" />
          <span className="grid min-w-0 flex-1 gap-1">
            <span className="type-small break-all font-mono!" dir="ltr">
              {siteHost ?? t("console.website.settings.noDomain")}
            </span>
            <span className="type-caption text-muted">
              {t("console.website.settings.freeAddress")}
            </span>
          </span>
          {view.published ? (
            <StatusChip
              icon={CircleCheck}
              label={t("console.website.settings.live")}
              tone="success"
            />
          ) : (
            <StatusChip icon={Clock} label={t("console.website.settings.notLive")} tone="default" />
          )}
        </li>
        {website.map((d) => (
          <li key={d.id} className={row}>
            <Globe aria-hidden className="mt-0.5 size-4 shrink-0 text-muted" />
            <span className="grid min-w-0 flex-1 gap-1">
              <span className="type-small break-all font-mono!" dir="ltr">
                {d.hostname}
              </span>
              <span className="type-caption text-muted">
                {t("console.website.settings.ownDomain")}
              </span>
            </span>
            {d.stage === "live" ? (
              <StatusChip
                icon={CircleCheck}
                label={t("console.website.settings.live")}
                tone="success"
              />
            ) : (
              <StatusChip
                icon={Clock}
                label={t("console.website.settings.domainNotLive")}
                tone="warning"
              />
            )}
          </li>
        ))}
        <li className={row}>
          <Globe aria-hidden className="mt-0.5 size-4 shrink-0 text-muted" />
          <span className="grid min-w-0 flex-1 gap-1">
            <b className="type-small">{t("console.website.settings.useOwnDomain")}</b>
            <span className="type-caption text-muted">
              {t("console.website.settings.ownDomainLike", { example })}
              {since ? ` ${since}` : ""}
            </span>
          </span>
          <Button size="sm" variant="secondary" onPress={() => void navigate("/settings/domains")}>
            <Plus aria-hidden className="size-4" />
            {t("console.website.settings.addDomain")}
          </Button>
        </li>
      </ul>
      <Notice kind="info">{priceNote}</Notice>
      <ArrowLink to="/settings/domains">{t("console.website.settings.manageDomains")}</ArrowLink>
    </div>
  );
}

const GENERATED_PATH: Partial<Record<SiteGeneratedKind, string>> = {
  timetable: "/timetable",
  branches: "/branches",
  programmes: "/programmes",
  events: "/events",
};

/** The generated pages: a switch per kind (the document's `generated` block). */
function Generated({
  doc,
  edit,
}: {
  doc: SiteDocumentV2;
  edit: (f: (d: SiteDocumentV2) => SiteDocumentV2, key?: string) => void;
}) {
  const t = useT();
  const set = (kind: SiteGeneratedKind, on: boolean) =>
    edit(
      (d) => ({
        ...d,
        generated: Object.fromEntries(
          SITE_GENERATED_KINDS.map((k) => [k, k === kind ? on : siteGeneratedOn(d, k)]),
        ),
      }),
      "settings:generated",
    );
  const help = (kind: SiteGeneratedKind) => {
    const own = GENERATED_PATH[kind] ? pageAtPath(doc, GENERATED_PATH[kind]!) : null;
    const base =
      kind === "branch"
        ? t("console.website.settings.gen.branchHelp", { count: chosenCount(doc, "branches") })
        : kind === "programme"
          ? t("console.website.settings.gen.programmeHelp", {
              count: chosenCount(doc, "programmes"),
            })
          : t.dynamic(`console.website.settings.gen.${kind}Help`, kind);
    return own ? `${base} ${t("console.website.settings.gen.ownPage", { path: own.path })}` : base;
  };
  return (
    <div className="grid gap-3">
      <p className="type-small text-muted">{t("console.website.settings.generatedHelp")}</p>
      <div className="grid gap-3 rounded-surface border border-separator bg-surface p-4">
        {SITE_GENERATED_KINDS.map((k) => (
          <Toggle
            key={k}
            help={help(k)}
            isSelected={siteGeneratedOn(doc, k)}
            label={t.dynamic(`console.website.settings.gen.${k}`, k)}
            onChange={(on) => set(k, on)}
          />
        ))}
      </div>
    </div>
  );
}

/**
 * Take the website offline; go back to the classic site (canvas EditorStepUp "Opens from Settings,
 * Going back"). Both ask "Confirm it's you" first, then their question (going-back.tsx).
 */
function GoingBack({
  view,
  siteHost,
  onReverted,
  onBeforeRevert,
}: {
  view: SiteEditorV2View;
  siteHost: string | null;
  onReverted: () => void;
  onBeforeRevert?: () => Promise<() => void>;
}) {
  const t = useT();
  const back = useGoingBack({ view, siteHost, onReverted, onBeforeRevert });

  const asks = (
    <span className="type-caption flex items-center gap-1.5 text-muted">
      <Lock aria-hidden className="size-3.5 shrink-0" />
      {t("console.website.stepUp.asks")}
    </span>
  );
  return (
    <>
      <div className="grid gap-3 rounded-surface border border-separator bg-surface p-4">
        <div className="flex items-start gap-3">
          <span className="grid min-w-0 flex-1 gap-1">
            <b className="type-small">{t("console.website.settings.offline")}</b>
            <span className="type-caption text-muted">
              {view.published
                ? t("console.website.settings.offlineHelp")
                : t("console.website.settings.offlineNotLive")}
            </span>
            {asks}
          </span>
          <Button
            isDisabled={!back.canOffline}
            size="sm"
            variant="danger-soft"
            onPress={() => back.start("offline")}
          >
            {t("console.website.settings.takeOffline")}
          </Button>
        </div>
        {back.canClassic ? (
          <>
            <hr className="border-separator" />
            <div className="flex items-start gap-3">
              <span className="grid min-w-0 flex-1 gap-1">
                <b className="type-small">{t("console.website.settings.classic")}</b>
                <span className="type-caption text-muted">
                  {t("console.website.settings.classicHelp")}
                </span>
                {asks}
              </span>
              <Button size="sm" variant="danger-soft" onPress={() => back.start("classic")}>
                {t("console.website.settings.goBack")}
              </Button>
            </div>
          </>
        ) : null}
      </div>
      {back.dialogs}
    </>
  );
}
