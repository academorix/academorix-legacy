import type { SiteEditorV2View } from "@academorix/api";
import {
  revokeAttemptKey,
  useAcademyAddOns,
  useCustomDomains,
  useRevertSiteV2,
  useUnpublishSite,
} from "@academorix/api/react";
import {
  SITE_GENERATED_KINDS,
  SITE_LIMITS,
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
  ArrowRight,
  ChevronDown,
  ChevronUp,
  CircleCheck,
  Clock,
  Globe,
  Lock,
  TriangleExclamation,
} from "@gravity-ui/icons";
import { Button, Chip } from "@heroui/react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router";

import { OverlaySheet, ResourceDrawer } from "@/components/dashboard/drawer";
import { formatDate } from "@/components/dashboard/format";
import { ViewSegment } from "@/components/dashboard/layout";
import { EnumCombobox } from "@/components/dashboard/pickers";
import { StatusChip, notify } from "@/components/platform";
import { useT } from "@/lib/i18n";

import { useDrawerWidth } from "./drawer-width";
import { AppSettings } from "./editor-app";
import { LangText, NATIVE_LANGUAGE, PlainText, Toggle, dirOf, type LangProps } from "./fields";
import { PublishConfirm, type PublishConfirmSpec } from "./publish-confirm";
import { chosenCount, missingByPlace, missingTranslations, pageAtPath } from "./publish-model";
import { useOwnDomainLine, usePlaceName } from "./publish-words";
import { ConfirmItsYou, needsStepUp } from "./widgets/confirm-its-you";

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
 *   Going back          take the website offline; back to the classic site (both confirmed, both
 *                       with a fresh second factor)
 * One page: which page, its search title and description, sharing image, hide from search.
 */

type Mode = "site" | "page";
type Jump = "seo" | "languages" | "address" | "app" | "generated" | "back";
const JUMPS: readonly Jump[] = ["seo", "languages", "address", "app", "generated", "back"];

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
  ...lp
}: LangProps & {
  /** Close the settings and select a section (App: "Open in Pages"). */
  onGoToSection?: (id: string) => void;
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
      <ResourceDrawer
        hideCancel
        headerActions={width.button}
        title={t("console.website.settings.title")}
        toolbar={
          <div className="flex flex-wrap items-center gap-3 px-1">
            <ViewSegment<Mode>
              ariaLabel={t("console.website.settings.for")}
              options={[
                { id: "site", label: t("console.website.settings.site") },
                { id: "page", label: t("console.website.settings.page") },
              ]}
              size="sm"
              value={mode}
              onChange={setMode}
            />
            <span className="type-caption ms-auto text-muted">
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
      </ResourceDrawer>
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
  ...lp
}: LangProps & {
  onGoToSection?: (id: string) => void;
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
      className="grid scroll-mt-4 gap-3"
      data-jump={j}
    >
      <h3 className="type-body font-semibold" id={`${base}-${j}`}>
        {title}
      </h3>
      {children}
    </section>
  );

  return (
    <div className="flex gap-6">
      <nav
        aria-label={t("console.website.settings.jump")}
        className="sticky top-0 hidden w-40 shrink-0 flex-col gap-1 self-start p-1.5 md:flex"
      >
        {JUMPS.map((j) => (
          <Button
            key={j}
            aria-current={current === j ? "true" : undefined}
            className="justify-start data-[current=true]:bg-accent-soft data-[current=true]:font-semibold"
            data-current={current === j}
            size="sm"
            variant="ghost"
            onPress={() => {
              setCurrent(j);
              refs.current[j]?.scrollIntoView({ behavior: "smooth", block: "start" });
              refs.current[j]?.querySelector<HTMLElement>("h3")?.focus({ preventScroll: true });
            }}
          >
            {t.dynamic(`console.website.settings.jumpTo.${j}`, j)}
          </Button>
        ))}
      </nav>
      <div className="grid min-w-0 flex-1 gap-6">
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
  const image = (
    <PlainText
      help={t("console.settings.website.ogImageHelp")}
      inputMode="url"
      label={t("console.settings.website.ogImage")}
      maxLength={SITE_LIMITS.url}
      value={seo.ogImage ?? ""}
      onChange={(v) => onChange({ ...seo, ogImage: v.trim() || null })}
    />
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
            <span className="type-small font-medium">{t("console.website.settings.inSearch")}</span>
            <div
              aria-label={t("console.website.settings.inSearchLabel")}
              className="grid gap-0.5 rounded-lg border border-separator bg-surface p-3"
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
              <Link
                className="inline-flex items-center gap-1 font-semibold text-link underline-offset-4 hover:underline focus-visible:rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                to="/settings/branding"
              >
                {t("console.website.settings.nameInBrand")}
                <ArrowRight aria-hidden className="size-3.5 rtl:-scale-x-100" />
              </Link>
            </p>
          </div>
          <div className="grid gap-1.5">
            <span className="type-small font-medium">{t("console.settings.website.ogImage")}</span>
            <div className="flex items-center gap-3">
              <span
                aria-hidden
                className="flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-md border border-separator"
                style={{ background: branding?.color ?? "var(--accent)" }}
              >
                {branding?.logoUrl && !seo.ogImage ? (
                  <img alt="" className="max-h-9 max-w-10 object-contain" src={branding.logoUrl} />
                ) : (
                  <Globe className="size-6 text-accent-foreground" />
                )}
              </span>
              <span className="grid min-w-0 flex-1 gap-0.5">
                <span className="type-small">
                  {seo.ogImage
                    ? t("console.website.settings.ownImage")
                    : t("console.website.settings.logoImage")}
                </span>
                <span className="type-caption break-all text-muted">
                  {seo.ogImage ?? t("console.website.settings.logoImageHelp")}
                </span>
              </span>
              <Button size="sm" variant="secondary" onPress={() => setChanging((v) => !v)}>
                {t("console.website.settings.changeImage")}
              </Button>
            </div>
            {changing || seo.ogImage ? image : null}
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
    </div>
  );
}

/** Which languages the site is published in, what is not translated yet, and the default. */
function Languages({
  doc,
  edit,
  lang,
}: LangProps & {
  doc: SiteDocumentV2;
  edit: (f: (d: SiteDocumentV2) => SiteDocumentV2, key?: string) => void;
}) {
  const t = useT();
  const name = (l: SiteLocale) => t.dynamic(`console.settings.website.lang.${l}`, l);
  const setOn = (l: SiteLocale, on: boolean) =>
    edit((d) => ({
      ...d,
      // Kept in the catalogue's order, so the site's language list never reshuffles.
      locales: SITE_LOCALES.filter((x) => (x === l ? on : d.locales.includes(x))),
    }));
  return (
    <div className="grid gap-4">
      <p className="type-small text-muted">{t("console.website.settings.languagesHelp")}</p>
      <ul className="grid gap-3 rounded-lg border border-separator bg-surface p-4">
        {SITE_LOCALES.map((l) => (
          <LanguageRow
            key={l}
            doc={doc}
            isDefault={l === doc.defaultLocale}
            isOn={doc.locales.includes(l)}
            lang={lang}
            locale={l}
            name={name}
            onChange={(on) => setOn(l, on)}
          />
        ))}
      </ul>
      <EnumCombobox
        label={t("console.website.settings.defaultLanguage")}
        options={doc.locales.map((id) => ({ id, label: NATIVE_LANGUAGE[id] }))}
        value={doc.defaultLocale}
        onChange={(id) => {
          const next = doc.locales.find((l) => l === id);
          if (next) edit((d) => ({ ...d, defaultLocale: next }));
        }}
      />
    </div>
  );
}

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
  const missing = isOn && !isDefault ? missingTranslations(doc, locale) : [];
  const help = isDefault
    ? t("console.website.settings.langDefault")
    : `${t.dynamic(`console.website.settings.langAbout.${locale}`, name(locale))} ${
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
        label={NATIVE_LANGUAGE[locale]}
        onChange={onChange}
      />
      {isDefault ? (
        <span className="-mt-1">
          <Chip size="sm" variant="soft">
            <Chip.Label>{t("console.website.settings.defaultTag")}</Chip.Label>
          </Chip>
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
                  {g.fields
                    .map((f) => t.dynamic(`console.website.publish.field.${f}`, f))
                    .join(", ")}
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
  const offer =
    ownDomain?.active && ownDomain.since
      ? t("console.website.settings.addOnActiveSince", { date: formatDate(ownDomain.since) })
      : ownDomain?.active || website.length > 0
        ? t("console.website.settings.addOnActive")
        : line.kind === "price"
          ? t(
              line.everyPlan
                ? "console.website.settings.addOnPriceEveryPlan"
                : "console.website.settings.addOnPrice",
              { price: formatMoney({ amountMinor: line.amountMinor, currency: line.currency }) },
            )
          : line.kind === "included"
            ? t("console.website.settings.addOnIncluded")
            : t("console.website.settings.addOnInApps");
  const row = "flex items-start gap-3 py-3 first:pt-0 last:pb-0";
  return (
    <div className="grid gap-3">
      <ul className="grid divide-y divide-separator rounded-lg border border-separator bg-surface p-4">
        <li className={row}>
          <Lock aria-hidden className="mt-0.5 size-4 shrink-0 text-muted" />
          <span className="grid min-w-0 flex-1 gap-0.5">
            <span className="type-small break-all font-mono" dir="ltr">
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
            <span className="grid min-w-0 flex-1 gap-0.5">
              <span className="type-small break-all font-mono" dir="ltr">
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
              {t("console.website.settings.ownDomainLike", { example })} {offer}
            </span>
          </span>
          <Button size="sm" variant="secondary" onPress={() => void navigate("/settings/domains")}>
            {t("console.website.settings.addDomain")}
          </Button>
        </li>
      </ul>
      <Link
        className="type-small inline-flex min-h-9 items-center gap-1 justify-self-start font-semibold text-link underline-offset-4 hover:underline focus-visible:rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
        to="/settings/domains"
      >
        {t("console.website.settings.manageDomains")}
        <ArrowRight aria-hidden className="size-3.5 rtl:-scale-x-100" />
      </Link>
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
      <div className="grid gap-3 rounded-lg border border-separator bg-surface p-4">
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
 * Take the website offline; go back to the classic site. Both confirmed, and both need a second
 * factor proved in the last 10 minutes (the server answers `step_up_required`): "Confirm it's
 * you" then sends the same request again with the same idempotency key. The server checks again.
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
  const unpublish = useUnpublishSite();
  const revert = useRevertSiteV2();
  const [ask, setAsk] = useState<"offline" | "classic" | null>(null);
  // The intent being retried after "Confirm it's you" (its idempotency key is kept).
  const [stepUp, setStepUp] = useState<{ what: "offline" | "classic"; key: string } | null>(null);

  const offline = async (key: string) => {
    try {
      const r = await unpublish.mutateAsync({ idempotencyKey: key });
      if (r.unpublished) notify.success(t("console.website.settings.offlineDone"));
    } catch (e) {
      if (needsStepUp(e)) return setStepUp({ what: "offline", key });
      notify.apiError(e);
      throw e;
    }
  };
  const classic = async (key: string) => {
    // An edit still waiting to autosave must not follow the revert (it would carry the old
    // version, be refused and raise a false "someone else saved" notice).
    const resume = await onBeforeRevert?.();
    try {
      await revert.mutateAsync({ idempotencyKey: key });
      notify.success(t("console.website.settings.classicDone"));
      onReverted();
    } catch (e) {
      resume?.();
      if (needsStepUp(e)) return setStepUp({ what: "classic", key });
      notify.apiError(e);
      throw e;
    }
  };
  const run = (what: "offline" | "classic", key: string) =>
    what === "offline" ? offline(key) : classic(key);

  const spec: PublishConfirmSpec | null =
    ask === "offline"
      ? {
          title: t("console.website.settings.offlineConfirmTitle"),
          body: t("console.website.settings.offlineConfirmBody"),
          note: t("console.website.settings.offlineConfirmNote"),
          cancelLabel: t("console.website.settings.keepOnline"),
          confirmLabel: t("console.website.settings.takeOffline"),
          tone: "danger",
        }
      : ask === "classic"
        ? {
            title: t("console.website.settings.classicConfirmTitle"),
            body: t("console.website.settings.classicConfirmBody"),
            cancelLabel: t("console.website.settings.keepNewDesign"),
            confirmLabel: t("console.website.settings.goBack"),
            tone: "danger",
          }
        : null;

  return (
    <>
      <div className="grid gap-3 rounded-lg border border-separator bg-surface p-4">
        <div className="flex items-start gap-3">
          <span className="grid min-w-0 flex-1 gap-0.5">
            <b className="type-small">{t("console.website.settings.offline")}</b>
            <span className="type-caption text-muted">
              {view.published
                ? t("console.website.settings.offlineHelp")
                : t("console.website.settings.offlineNotLive")}
            </span>
          </span>
          <Button
            isDisabled={!view.published}
            size="sm"
            variant="danger-soft"
            onPress={() => setAsk("offline")}
          >
            {t("console.website.settings.takeOffline")}
          </Button>
        </div>
        {view.canRevert ? (
          <>
            <hr className="border-separator" />
            <div className="flex items-start gap-3">
              <span className="grid min-w-0 flex-1 gap-0.5">
                <b className="type-small">{t("console.website.settings.classic")}</b>
                <span className="type-caption text-muted">
                  {t("console.website.settings.classicHelp")}
                </span>
              </span>
              <Button size="sm" variant="danger-soft" onPress={() => setAsk("classic")}>
                {t("console.website.settings.goBack")}
              </Button>
            </div>
          </>
        ) : null}
      </div>
      <PublishConfirm
        isOpen={ask !== null}
        spec={spec}
        onConfirm={() => (ask ? run(ask, revokeAttemptKey()) : undefined)}
        onOpenChange={(open) => !open && setAsk(null)}
      />
      <ConfirmItsYou
        detail={siteHost ?? ""}
        isOpen={!!stepUp}
        what={
          stepUp?.what === "classic"
            ? t("console.website.settings.stepUp.classic")
            : t("console.website.settings.stepUp.offline")
        }
        onCancel={() => setStepUp(null)}
        onConfirmed={() => {
          const s = stepUp;
          setStepUp(null);
          if (s) void run(s.what, s.key).catch(() => undefined);
        }}
      />
    </>
  );
}
