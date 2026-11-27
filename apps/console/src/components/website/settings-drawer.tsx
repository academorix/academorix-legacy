import type { SiteEditorV2View } from "@academorix/api";
import { useCustomDomains, useRevertSiteV2, useUnpublishSite } from "@academorix/api/react";
import {
  searchConsoleToken,
  SITE_LIMITS,
  SITE_LOCALES,
  type SiteDocumentV2,
  type SiteLocale,
  type SiteSeo,
} from "@academorix/domain";
import { Button } from "@heroui/react";
import { useState } from "react";
import { Link } from "react-router";

import { ConfirmDialog } from "@/components/dashboard/crud/confirm-dialog";
import { OverlaySheet, ResourceDrawer } from "@/components/dashboard/drawer";
import { EnumCombobox } from "@/components/dashboard/pickers";
import { notify } from "@/components/platform";
import { useT } from "@/lib/i18n";

import { Choice, FieldGroup, LangText, PlainText, Toggle, type LangProps } from "./fields";

/*
 * The editor's Settings drawer (plan §3): what applies to the whole site or to a page as search
 * engines and link previews see it, the languages, where the site lives (read-only; domains are
 * managed in Settings → Domains), and the two ways back: take the website offline, or return to
 * the classic site. Both are confirmed (they change what visitors see at once).
 */

export function SettingsDrawer({
  isOpen,
  onOpenChange,
  doc,
  view,
  edit,
  siteHost,
  onReverted,
  onBeforeRevert,
  ...lp
}: LangProps & {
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
  const [pageId, setPageId] = useState(doc.pages[0]?.id ?? null);
  const page = doc.pages.find((p) => p.id === pageId) ?? doc.pages[0] ?? null;
  const setSeo = (seo: SiteSeo) => edit((d) => ({ ...d, seo }), "settings:seo");
  const setPageSeo = (id: string, seo: SiteSeo) =>
    edit(
      (d) => ({ ...d, pages: d.pages.map((p) => (p.id === id ? { ...p, seo } : p)) }),
      `settings:seo:${id}`,
    );

  return (
    <OverlaySheet
      ariaLabel={t("console.website.settings.title")}
      isOpen={isOpen}
      size="md"
      onOpenChange={onOpenChange}
    >
      <ResourceDrawer hideCancel title={t("console.website.settings.title")}>
        <div className="grid gap-5">
          <FieldGroup title={t("console.website.settings.site")}>
            <SeoFields {...lp} site seo={doc.seo} onChange={setSeo} />
          </FieldGroup>

          {page ? (
            <FieldGroup title={t("console.website.settings.page")}>
              <EnumCombobox
                label={t("console.website.settings.whichPage")}
                options={doc.pages.map((p) => ({
                  id: p.id,
                  label: p.title[lp.lang] || p.title[lp.defaultLocale] || p.path,
                  description: p.path,
                }))}
                value={page.id}
                onChange={(id) => id && setPageId(id)}
              />
              <SeoFields
                {...lp}
                seo={page.seo ?? {}}
                onChange={(seo) => setPageSeo(page.id, seo)}
              />
            </FieldGroup>
          ) : null}

          <FieldGroup title={t("console.website.settings.languages")}>
            <Languages doc={doc} edit={edit} />
          </FieldGroup>

          <FieldGroup title={t("console.website.settings.domain")}>
            <Domains siteHost={siteHost} />
          </FieldGroup>

          <FieldGroup title={t("console.website.settings.danger")}>
            <GoingBack view={view} onBeforeRevert={onBeforeRevert} onReverted={onReverted} />
          </FieldGroup>
        </div>
      </ResourceDrawer>
    </OverlaySheet>
  );
}

function SeoFields({
  seo,
  onChange,
  site,
  ...lp
}: LangProps & { seo: SiteSeo; onChange: (s: SiteSeo) => void; site?: boolean }) {
  const t = useT();
  return (
    <>
      <LangText
        {...lp}
        help={site ? t("console.website.settings.siteTitleHelp") : undefined}
        label={t("console.settings.website.seoTitle")}
        maxLength={SITE_LIMITS.title}
        value={seo.title}
        onChange={(title) => onChange({ ...seo, title })}
      />
      <LangText
        {...lp}
        multiline
        label={t("console.settings.website.seoDescription")}
        maxLength={SITE_LIMITS.seoDescription}
        value={seo.description}
        onChange={(description) => onChange({ ...seo, description })}
      />
      <PlainText
        help={t("console.settings.website.ogImageHelp")}
        inputMode="url"
        label={t("console.settings.website.ogImage")}
        maxLength={SITE_LIMITS.url}
        value={seo.ogImage ?? ""}
        onChange={(v) => onChange({ ...seo, ogImage: v.trim() || null })}
      />
      <Toggle
        isSelected={!!seo.noIndex}
        label={
          site
            ? t("console.settings.website.noIndexSite")
            : t("console.settings.website.noIndexPage")
        }
        onChange={(noIndex) => onChange({ ...seo, noIndex })}
      />
      {site ? (
        <PlainText
          help={t("console.settings.website.googleVerificationHelp")}
          label={t("console.settings.website.googleVerification")}
          maxLength={SITE_LIMITS.url}
          value={seo.googleVerification ?? ""}
          onChange={(v) =>
            // A pasted <meta> tag keeps only its code; anything else is kept as typed so the
            // save check can name it.
            onChange({ ...seo, googleVerification: searchConsoleToken(v) ?? (v.trim() || null) })
          }
        />
      ) : null}
    </>
  );
}

/** Which languages the site is published in, and its default (always on). */
function Languages({
  doc,
  edit,
}: {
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
    <>
      {SITE_LOCALES.map((l) => (
        <Toggle
          key={l}
          isDisabled={l === doc.defaultLocale}
          isSelected={doc.locales.includes(l)}
          label={name(l)}
          onChange={(on) => setOn(l, on)}
        />
      ))}
      <Choice<SiteLocale>
        fallback={doc.defaultLocale}
        label={t("console.website.settings.defaultLanguage")}
        options={doc.locales.map((id) => ({ id, label: name(id) }))}
        value={doc.defaultLocale}
        onChange={(defaultLocale) => edit((d) => ({ ...d, defaultLocale }))}
      />
      <p className="type-small text-muted">{t("console.website.settings.languagesHelp")}</p>
    </>
  );
}

/** Where the site lives, read-only: the academy's own host, then its website domains. */
function Domains({ siteHost }: { siteHost: string | null }) {
  const t = useT();
  const domains = useCustomDomains();
  const website = (domains.data?.domains ?? []).filter(
    (d) => d.purpose === "website" && d.status === "verified",
  );
  return (
    <>
      <ul className="grid gap-1">
        {siteHost ? (
          <li className="type-small break-all" dir="ltr">
            {siteHost}
          </li>
        ) : null}
        {website.map((d) => (
          <li key={d.id} className="type-small break-all" dir="ltr">
            {d.hostname}
            {d.stage === "live" ? "" : ` · ${t("console.website.settings.domainNotLive")}`}
          </li>
        ))}
      </ul>
      {!siteHost && website.length === 0 ? (
        <p className="type-small text-muted">{t("console.website.settings.noDomain")}</p>
      ) : null}
      <Link
        className="type-small inline-flex min-h-9 items-center font-semibold text-link underline-offset-4 hover:underline"
        to="/settings/domains"
      >
        {t("console.website.settings.manageDomains")}
      </Link>
    </>
  );
}

/** Take the website offline; go back to the classic site. Both confirmed. */
function GoingBack({
  view,
  onReverted,
  onBeforeRevert,
}: {
  view: SiteEditorV2View;
  onReverted: () => void;
  onBeforeRevert?: () => Promise<() => void>;
}) {
  const t = useT();
  const unpublish = useUnpublishSite();
  const revert = useRevertSiteV2();
  const [ask, setAsk] = useState<"offline" | "classic" | null>(null);

  const offline = async () => {
    try {
      const r = await unpublish.mutateAsync({});
      if (r.unpublished) notify.success(t("console.website.settings.offlineDone"));
    } catch (e) {
      notify.apiError(e);
    }
  };
  const classic = async () => {
    // An edit still waiting to autosave must not follow the revert (it would carry the old
    // version, be refused and raise a false "someone else saved" notice).
    const resume = await onBeforeRevert?.();
    try {
      await revert.mutateAsync({});
      notify.success(t("console.website.settings.classicDone"));
      onReverted();
    } catch (e) {
      resume?.();
      notify.apiError(e);
    }
  };

  return (
    <>
      <p className="type-small text-muted">{t("console.website.settings.offlineHelp")}</p>
      <Button
        className="justify-self-start"
        isDisabled={!view.published}
        size="sm"
        variant="danger-soft"
        onPress={() => setAsk("offline")}
      >
        {t("console.website.settings.offline")}
      </Button>
      {view.canRevert ? (
        <>
          <p className="type-small text-muted">{t("console.website.settings.classicHelp")}</p>
          <Button
            className="justify-self-start"
            size="sm"
            variant="danger-soft"
            onPress={() => setAsk("classic")}
          >
            {t("console.website.settings.classic")}
          </Button>
        </>
      ) : null}
      <ConfirmDialog
        isOpen={ask !== null}
        spec={
          ask === "offline"
            ? {
                title: t("console.website.settings.offlineConfirmTitle"),
                body: t("console.website.settings.offlineConfirmBody"),
                confirmLabel: t("console.website.settings.offline"),
              }
            : ask === "classic"
              ? {
                  title: t("console.website.settings.classicConfirmTitle"),
                  body: t("console.website.settings.classicConfirmBody"),
                  confirmLabel: t("console.website.settings.classic"),
                }
              : null
        }
        onConfirm={() => (ask === "offline" ? offline() : classic())}
        onOpenChange={(open) => !open && setAsk(null)}
      />
    </>
  );
}
