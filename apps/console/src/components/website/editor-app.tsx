import type { SiteEditorV2View } from "@academorix/api";
import { useAcademyPlan } from "@academorix/api/react";
import {
  ACADEMY_PLANS,
  ACADEMORIX_APP,
  ADD_ONS,
  formatMoney,
  siteAppOn,
  type AcademyPlanId,
  type SiteAppBanner,
  type SiteBrandedApp,
  type SiteDocumentV2,
  type SiteLocale,
} from "@academorix/domain";
import { roleMayHave } from "@academorix/iam";
import { useTenant } from "@academorix/tenancy";
import { ArrowRight, CircleCheck, CircleXmark, Clock, Xmark } from "@gravity-ui/icons";
import { Suspense, useState, type ReactNode } from "react";
import { Link } from "react-router";

import { ViewSegment } from "@/components/dashboard/layout";
import { Notice, StatusChip } from "@/components/platform";
import { useConsoleSession } from "@/lib/console-session";
import { useT } from "@/lib/i18n";

import { EditorCrest } from "./editor-crest";
import { Toggle } from "./fields";
import { sectionHeading } from "./website-model";
import { useWordsIn } from "./widgets/strings";

/*
 * Website settings, App (canvas EditorApp): which app the website promotes and where. The app
 * comes from the academy's add-ons and can't be picked here:
 *   live        the academy's own store app (the branded store app add-on): its name, the App
 *               Store id and the Google Play package from the add-on, "Manage the add-on in Apps"
 *   in_review   its own app waits for Apple and Google: the site promotes the Academorix app with
 *               the academy chosen until both approve, then switches by itself
 *   none        the shared Academorix app, opening with the academy chosen, the link families
 *               get, and "Get your own app" with the add-on's price from the price book
 * Then "Show the app banner on phones" (the document's `appBanner.phones`), where else the app is
 * offered (the Get the app section, the done pages, /app), and a preview of the banner on a phone.
 * Prices come from the price book only (never typed here); the add-on's state from the server.
 */

/** The academy's prices are in dirhams (the price book holds AED, SAR and USD). */
const CURRENCY = "AED";

/** The branded app add-on's price as the book holds it for this academy, or null. */
export function brandedAppPrice(
  plan: AcademyPlanId | null,
): { amountMinor: number; setupMinor: number | null; from: AcademyPlanId } | null {
  const def = ADD_ONS.branded_app;
  const on = (id: AcademyPlanId) => {
    const s = def.perPlan[id];
    if (s.kind !== "price") return null;
    const amountMinor = s.amount[CURRENCY];
    if (typeof amountMinor !== "number" || !Number.isInteger(amountMinor)) return null;
    const setup = s.setup?.[CURRENCY];
    return { amountMinor, setupMinor: typeof setup === "number" ? setup : null };
  };
  const from = def.minimumPlan ?? "business";
  const own = plan ? on(plan) : null;
  const first = on(from);
  if (own) return { ...own, from };
  return first ? { ...first, from } : null;
}

function useAddOnLine(): string {
  const t = useT();
  const role = useConsoleSession().me?.consoleRole ?? null;
  const plan = useAcademyPlan(roleMayHave(role, "settings.billing.manage"));
  const p = brandedAppPrice(plan.data?.plan ?? null);
  if (!p) return t("console.website.app.addOnInApps");
  const money = (m: number) => formatMoney({ amountMinor: m, currency: CURRENCY });
  return p.setupMinor
    ? t("console.website.app.addOnLine", {
        price: money(p.amountMinor),
        setup: money(p.setupMinor),
        plan: ACADEMY_PLANS[p.from].name,
      })
    : t("console.website.app.addOnLineNoSetup", {
        price: money(p.amountMinor),
        plan: ACADEMY_PLANS[p.from].name,
      });
}

const card = "grid gap-0 divide-y divide-separator rounded-lg border border-separator bg-surface";
const row = "flex items-start gap-3 p-3";
const actionLink =
  "type-caption inline-flex min-h-8 items-center gap-1 justify-self-start font-semibold text-link underline-offset-4 hover:underline focus-visible:rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus";

/** The Academorix app's icon (the console's own app icon). */
function AcademorixIcon({ size }: { size: number }) {
  return (
    <img
      alt=""
      className="shrink-0 rounded-xl bg-surface-tertiary"
      height={size}
      src="/icon-192.png"
      width={size}
    />
  );
}

/** The academy's own app icon: its crest on a rounded tile. */
function OwnIcon({ size }: { size: number }) {
  return (
    <span
      aria-hidden
      className="flex shrink-0 items-center justify-center overflow-hidden rounded-xl border border-separator bg-surface"
      style={{ width: size, height: size }}
    >
      <EditorCrest size={Math.round(size * 0.6)} />
    </span>
  );
}

function StoreRow({ store, value, note }: { store: string; value: ReactNode; note: string }) {
  return (
    <li className={row}>
      <span className="grid min-w-0 flex-1 gap-0.5">
        <b className="type-small">{store}</b>
        {value}
      </span>
      <span className="type-caption shrink-0 text-muted">{note}</span>
    </li>
  );
}

export function AppSettings({
  doc,
  view,
  edit,
  lang,
  siteHost,
  onGoToSection,
}: {
  /** The site's own host (`<slug>.<sites apex>`), when this console knows it. */
  siteHost: string | null;
  doc: SiteDocumentV2;
  view: SiteEditorV2View;
  edit: (f: (d: SiteDocumentV2) => SiteDocumentV2, key?: string) => void;
  lang: SiteLocale;
  /** Close the settings and select a section (the Get the app section's "Open in Pages"). */
  onGoToSection?: (id: string) => void;
}) {
  const t = useT();
  const { tenant } = useTenant();
  const addOn = useAddOnLine();
  const app: SiteBrandedApp = view.brandedApp;
  const academy = tenant?.name ?? "";
  const own = app.status === "live" && !!app.name;
  // Never taken, or taken and ended: either way the website promotes the shared Academorix app.
  const shared = app.status === "none" || app.status === "ended";
  const phones = siteAppOn(doc, "phones");
  const setBanner = (patch: SiteAppBanner) =>
    edit((d) => ({ ...d, appBanner: { ...d.appBanner, ...patch } }), "settings:appBanner");
  const appSection = doc.pages
    .flatMap((p) => p.sections.map((s) => ({ page: p, s })))
    .find((x) => x.s.kind === "app" && !x.s.hidden);
  const shown = own ? app.name! : ACADEMORIX_APP.name;
  const onChip = (on: boolean) =>
    on ? (
      <StatusChip icon={CircleCheck} label={t("console.website.app.on")} tone="success" />
    ) : (
      <StatusChip icon={Clock} label={t("console.website.app.off")} tone="default" />
    );

  return (
    <div className="grid gap-4">
      <p className="type-small text-muted">{t("console.website.app.intro")}</p>
      <div className="flex flex-col gap-6 xl:flex-row">
        <div className="grid min-w-0 flex-1 gap-4">
          <div className="grid gap-2">
            <span className="type-small font-medium">{t("console.website.app.promotes")}</span>
            {shared ? (
              <ul className={card}>
                <li className={row}>
                  <AcademorixIcon size={44} />
                  <span className="grid min-w-0 flex-1 gap-1">
                    <span className="flex flex-wrap items-center gap-2">
                      <b className="type-small">{ACADEMORIX_APP.name}</b>
                      <span className="type-caption rounded-full bg-surface-secondary px-2 py-0.5">
                        {t("console.website.app.shared")}
                      </span>
                    </span>
                    <span className="type-caption text-muted">
                      {app.status === "ended"
                        ? t("console.website.app.endedLine", { academy })
                        : t("console.website.app.sharedLine", { academy })}
                    </span>
                  </span>
                  {app.status === "ended" ? (
                    <StatusChip
                      icon={CircleXmark}
                      label={t("console.website.app.addOnEnded")}
                      tone="default"
                    />
                  ) : (
                    <StatusChip
                      icon={CircleCheck}
                      label={t("console.website.app.live")}
                      tone="success"
                    />
                  )}
                </li>
                <li className={row}>
                  <span className="grid min-w-0 flex-1 gap-0.5">
                    <b className="type-small">{t("console.website.app.linkFamilies")}</b>
                    <span className="type-caption break-all font-mono text-muted" dir="ltr">
                      {`academorix.com/app?academy=${tenant?.slug ?? ""}`}
                    </span>
                  </span>
                </li>
              </ul>
            ) : (
              <ul className={card}>
                <li className={row}>
                  <OwnIcon size={44} />
                  <span className="grid min-w-0 flex-1 gap-1">
                    <span className="flex flex-wrap items-center gap-2">
                      <b className="type-small">{app.name ?? academy}</b>
                      <span className="type-caption rounded-full bg-surface-secondary px-2 py-0.5">
                        {t("console.website.app.own")}
                      </span>
                    </span>
                    <span className="type-caption text-muted">
                      {app.status === "in_review"
                        ? t("console.website.app.reviewing", { academy })
                        : addOn}
                    </span>
                  </span>
                  {app.status === "in_review" ? (
                    <StatusChip
                      icon={Clock}
                      label={t("console.website.app.inReview")}
                      tone="warning"
                    />
                  ) : (
                    <StatusChip
                      icon={CircleCheck}
                      label={t("console.website.app.live")}
                      tone="success"
                    />
                  )}
                </li>
                <StoreRow
                  note={
                    app.appStoreId
                      ? t("console.website.app.fromAddOn")
                      : t("console.website.app.notYet")
                  }
                  store={t("console.website.app.appStore")}
                  value={
                    app.appStoreId ? (
                      <span className="type-caption font-mono" dir="ltr">
                        {t("console.website.app.appStoreId", {
                          name: app.name ?? "",
                          id: app.appStoreId,
                        })}
                      </span>
                    ) : (
                      <span className="type-caption text-muted">
                        {t("console.website.app.afterApproval")}
                      </span>
                    )
                  }
                />
                <StoreRow
                  note={
                    app.playPackage
                      ? t("console.website.app.fromAddOn")
                      : t("console.website.app.notYet")
                  }
                  store={t("console.website.app.googlePlay")}
                  value={
                    app.playPackage ? (
                      <span className="type-caption font-mono" dir="ltr">
                        {app.playPackage}
                      </span>
                    ) : (
                      <span className="type-caption text-muted">
                        {t("console.website.app.afterApproval")}
                      </span>
                    )
                  }
                />
              </ul>
            )}
            {shared ? (
              <div className="flex items-start gap-3 rounded-lg border border-separator bg-surface p-3">
                <span className="grid min-w-0 flex-1 gap-1">
                  <b className="type-small">{t("console.website.app.getOwn")}</b>
                  <span className="type-caption text-muted">
                    {t("console.website.app.getOwnLine", { addOn })}
                  </span>
                </span>
                <Link className={actionLink} to="/apps">
                  {t("console.website.app.seeInApps")}
                  <ArrowRight aria-hidden className="size-3.5 rtl:-scale-x-100" />
                </Link>
              </div>
            ) : (
              <Link className={actionLink} to="/apps">
                {app.status === "in_review"
                  ? t("console.website.app.whereStands")
                  : t("console.website.app.manage")}
                <ArrowRight aria-hidden className="size-3.5 rtl:-scale-x-100" />
              </Link>
            )}
          </div>

          <div className="grid gap-3 rounded-lg border border-separator bg-surface p-4">
            <Toggle
              help={t("console.website.app.bannerHelp")}
              isSelected={phones}
              label={t("console.website.app.banner")}
              onChange={(on) => setBanner({ phones: on })}
            />
            {!phones ? (
              <Notice kind="info">{t("console.website.app.bannerOff", { app: shown })}</Notice>
            ) : null}
          </div>

          {own ? (
            <div className="grid gap-2">
              <span className="type-small font-medium">{t("console.website.app.where")}</span>
              <ul className={card}>
                <li className={row}>
                  <span className="grid min-w-0 flex-1 gap-0.5">
                    <b className="type-small">{t("console.website.app.home")}</b>
                    <span className="type-caption text-muted">
                      {appSection
                        ? t("console.website.app.homeLine")
                        : t("console.website.app.homeNone")}
                    </span>
                  </span>
                  {appSection && onGoToSection ? (
                    <button
                      className={actionLink}
                      type="button"
                      onClick={() => onGoToSection(appSection.s.id)}
                    >
                      {t("console.website.app.openInPages")}
                    </button>
                  ) : (
                    onChip(!!appSection)
                  )}
                </li>
                <li className={row}>
                  <span className="grid min-w-0 flex-1 gap-0.5">
                    <b className="type-small">{t("console.website.app.done")}</b>
                    <span className="type-caption text-muted">
                      {t("console.website.app.doneLine")}
                    </span>
                  </span>
                  {onChip(siteAppOn(doc, "done"))}
                </li>
                <li className={row}>
                  <span className="grid min-w-0 flex-1 gap-0.5">
                    <b className="type-small">{t("console.website.app.page")}</b>
                    {siteHost ? (
                      <span className="type-caption break-all font-mono text-muted" dir="ltr">
                        {`${siteHost}/app`}
                      </span>
                    ) : null}
                  </span>
                  {onChip(siteAppOn(doc, "page"))}
                </li>
              </ul>
              {!appSection ? (
                <>
                  <p className="type-caption flex items-center gap-1.5 text-muted" role="status">
                    <Clock aria-hidden className="size-3.5 shrink-0" />
                    <b className="font-semibold text-foreground">
                      {t("console.website.app.notOnHome")}
                    </b>
                    {siteAppOn(doc, "done") && siteAppOn(doc, "page")
                      ? t("console.website.app.otherTwoOn")
                      : t("console.website.app.otherPlacesOff")}
                  </p>
                  <p className="type-caption text-muted">
                    {t("console.website.app.sectionLikeAny")}
                  </p>
                </>
              ) : null}
            </div>
          ) : null}
        </div>

        <div className="grid w-full shrink-0 content-start gap-2 xl:w-[300px]">
          <Suspense fallback={null}>
            <BannerPreview
              academy={academy}
              app={app}
              doc={doc}
              lang={lang}
              own={own}
              phones={phones}
            />
          </Suspense>
        </div>
      </div>
    </div>
  );
}

/**
 * The banner as a family sees it on a phone: Safari's own banner over Home on an iPhone, the
 * site's banner on Android (its words in the site's language). With the banner off, the page
 * alone. Decorative: the settings beside it say everything in words.
 */
function BannerPreview({
  app,
  own,
  academy,
  doc,
  lang,
  phones,
}: {
  app: SiteBrandedApp;
  own: boolean;
  academy: string;
  doc: SiteDocumentV2;
  lang: SiteLocale;
  phones: boolean;
}) {
  const t = useT();
  const [device, setDevice] = useState<"iphone" | "android">("iphone");
  const langs: readonly SiteLocale[] = doc.locales.filter((l) => l === "en" || l === "ar");
  const [shownLang, setShownLang] = useState<SiteLocale>(
    langs.includes(lang) ? lang : (langs[0] ?? doc.defaultLocale),
  );
  const w = useWordsIn(shownLang === "ar" ? "ar" : shownLang === "ru" ? "ru" : "en");
  const home = doc.pages.find((p) => p.path === "/") ?? doc.pages[0];
  const hero = home?.sections.find((s) => s.kind === "hero" && !s.hidden);
  const title = hero ? sectionHeading(hero, shownLang) : "";
  const lead =
    hero && hero.kind === "hero" ? (hero.subtitle?.[shownLang] ?? "").split("\n")[0] : "";
  const name = own ? (app.name ?? academy) : ACADEMORIX_APP.name;
  const icon = own ? <OwnIcon size={36} /> : <AcademorixIcon size={36} />;
  const heading =
    app.status === "live"
      ? t("console.website.app.livePreview")
      : app.status === "in_review"
        ? t("console.website.app.previewUntil")
        : t("console.website.app.preview");

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <b className="type-small flex-1">{heading}</b>
        <ViewSegment<"iphone" | "android">
          ariaLabel={t("console.website.app.device")}
          options={[
            { id: "iphone", label: t("console.website.app.iphone") },
            { id: "android", label: t("console.website.app.android") },
          ]}
          size="sm"
          value={device}
          onChange={setDevice}
        />
        {langs.length > 1 ? (
          <ViewSegment<SiteLocale>
            ariaLabel={t("console.website.app.language")}
            options={langs.map((l) => ({ id: l, label: l === "ar" ? "ع" : l.toUpperCase() }))}
            size="sm"
            value={shownLang}
            onChange={setShownLang}
          />
        ) : null}
      </div>
      <div className="flex justify-center rounded-lg bg-surface-secondary p-4">
        <div
          aria-hidden
          className="relative flex h-[440px] w-[220px] flex-col overflow-hidden rounded-4xl border-[6px] border-foreground/85 bg-background"
          dir={shownLang === "ar" ? "rtl" : "ltr"}
          lang={shownLang}
        >
          <div className="type-caption flex h-6 shrink-0 items-center px-4 font-semibold" dir="ltr">
            9:41
          </div>
          {phones ? (
            device === "iphone" ? (
              <div className="flex shrink-0 items-center gap-2 border-b border-separator bg-surface-secondary py-2 pe-2 ps-1">
                <Xmark className="size-3 shrink-0 text-muted" />
                {icon}
                <span className="grid min-w-0 flex-1 gap-0.5 leading-tight">
                  <b className="type-caption truncate">{name}</b>
                  <span className="type-caption truncate text-muted">{academy}</span>
                  <span className="type-caption truncate text-muted">
                    {w("console.website.widgets.app.free")}
                  </span>
                </span>
                <span className="type-caption rounded-full bg-background px-2.5 py-1 font-semibold ring-1 ring-separator">
                  {w("console.website.widgets.app.view")}
                </span>
              </div>
            ) : (
              <div className="flex shrink-0 items-center gap-2 border-b border-separator bg-surface py-2 pe-2 ps-1">
                <Xmark className="size-3 shrink-0 text-muted" />
                {icon}
                <span className="grid min-w-0 flex-1 gap-0.5 leading-tight">
                  <b className="type-caption truncate">{name}</b>
                  <span className="type-caption text-muted">
                    {own
                      ? w("console.website.widgets.app.getOwn", { app: name })
                      : w("console.website.widgets.app.getShared", { academy })}
                  </span>
                </span>
              </div>
            )
          ) : null}
          <div className="flex shrink-0 items-center gap-2 border-b border-separator px-3 py-2">
            <EditorCrest size={18} />
            <b className="type-caption min-w-0 flex-1 truncate">{academy}</b>
            <span className="type-caption text-muted">{w("console.website.widgets.app.menu")}</span>
          </div>
          <div className="grid content-start gap-2 bg-accent px-3 py-5 text-accent-foreground">
            <b className="type-body font-semibold leading-tight">{title || academy}</b>
            {lead ? <span className="type-caption opacity-90">{lead}</span> : null}
          </div>
        </div>
      </div>
      <p className="type-caption text-muted">{t("console.website.app.previewCaption")}</p>
    </>
  );
}
