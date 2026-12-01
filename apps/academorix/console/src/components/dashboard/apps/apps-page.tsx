import { useTrack } from "@academorix/analytics/react";
import {
  ArrowUpRightFromSquare,
  Bell,
  Calendar,
  CircleCheck,
  Display,
  FloppyDisk,
  Keyboard,
  LogoApple,
  LogoGooglePlay,
  LogoWindows,
  Persons,
  Printer,
  QrCode,
  ShieldCheck,
  Smartphone,
  Tray,
} from "@gravity-ui/icons";
import { Button, Card, buttonVariants } from "@heroui/react";
import { clsx } from "clsx";
import QRCode from "qrcode";
import {
  useEffect,
  useMemo,
  useState,
  type ComponentType,
  type ReactNode,
  type SVGProps,
} from "react";
import { Link, useNavigate } from "react-router";

import { SpotIllustration, type SpotName } from "@/components/dashboard/spot-illustration";
import {
  AttentionChip,
  LifecycleChip,
  notify,
  SHORTCUTS,
  ShortcutKbd,
  SubPageHeader,
} from "@/components/platform";
import { PHONE_PLATFORMS, phonePlatform, type PhonePlatform } from "@/functions/app-promo.function";
import {
  APPS_PAGE_AREA,
  APPS_PAGE_CTA,
  appsCardOrder,
  desktopCardState,
  desktopPlatform,
  FRONT_DESK_PATHS,
  frontDeskActions,
  SESSIONS_PATH,
  type AppsCard,
  type AppsPageCta,
  type DesktopInstaller,
  type DesktopPlatform,
  type PlatformHints,
} from "@/functions/apps-page-model.function";
import { useConsoleSession } from "@/components/console-session/console-session";
import {
  isDesktop,
  isTauriShell,
  openKiosk,
  openScheduleWindow,
} from "@/functions/desktop.function";
import { useI18n } from "@/components/i18n/i18n";
import { stationOwner } from "@/functions/kiosk-lock.function";
import { appLinkUrl, desktopDownloadUrl, phoneAppUrl } from "@/functions/landing.function";
import { pathEnabled } from "@/functions/modules.function";
import { APP_VERSION } from "@/functions/remote-config.function";

/*
 * Apps (backlog X19): get people into the desktop and phone apps. A sub-page (no sidebar entry;
 * the account menu and the help panel link here) with a centred headline and a bento of four
 * cards: the desktop app, the phone app, the front desk and "stay signed in everywhere". Each
 * card carries a small sample built from real components (decorative, hidden from assistive
 * tech). The rules (installer to offer, card order, desktop state) are in `apps-page-model.ts`;
 * every link comes from `lib/landing.ts`, so no installer or store URL lives in the console.
 */

type Icon = ComponentType<SVGProps<SVGSVGElement>>;
type Click = (target: AppsPageCta) => void;

const EXTERNAL = { target: "_blank", rel: "noopener noreferrer" } as const;

const SPAN: Record<AppsCard, string> = {
  desktop: "md:col-span-2",
  mobile: "lg:row-span-2",
  frontDesk: "",
  everywhere: "md:col-span-2 lg:col-span-1",
};

/** The same cards in one column, for the account drawer's "Get the apps" view. */
export function AppsPanel() {
  return <AppsCards layout="panel" />;
}

export function AppsPage() {
  return <AppsCards layout="page" />;
}

function AppsCards({ layout }: { layout: "page" | "panel" }) {
  const { t } = useI18n();
  const track = useTrack();
  // The device does not change while the page is open.
  const nav = useMemo(() => navigator as unknown as PlatformHints, []);
  const platform = useMemo(() => desktopPlatform(nav), [nav]);
  const inDesktopApp = isDesktop();
  const click: Click = (target) => track("click", { target, area: APPS_PAGE_AREA });

  const cards: Record<AppsCard, ReactNode> = {
    desktop: <DesktopCard click={click} inDesktopApp={inDesktopApp} platform={platform} />,
    mobile: <MobileCard click={click} nav={nav} platform={platform} />,
    frontDesk: <FrontDeskCard click={click} inDesktopApp={inDesktopApp} />,
    everywhere: <EverywhereCard click={click} inDesktopApp={inDesktopApp} />,
  };

  const panel = layout === "panel";
  return (
    <div className={clsx("mx-auto w-full pb-8", panel ? "space-y-6" : "max-w-6xl space-y-8")}>
      {panel ? null : <SubPageHeader title={t("console.appsPage.title")} />}
      {panel ? null : (
        <div className="mx-auto max-w-2xl space-y-3 text-center">
          <h2 className="type-display text-balance">{t("console.appsPage.headline")}</h2>
          <p className="type-body-lg text-balance text-muted">{t("console.appsPage.lead")}</p>
        </div>
      )}
      <ul
        aria-label={t("console.appsPage.cardsLabel")}
        className={clsx(
          "grid grid-flow-dense grid-cols-1 gap-4",
          panel ? "" : "md:grid-cols-2 lg:grid-cols-3",
        )}
      >
        {appsCardOrder(platform).map((card) => (
          <li key={card} className={clsx("flex min-w-0", panel ? "" : SPAN[card])}>
            {cards[card]}
          </li>
        ))}
      </ul>
    </div>
  );
}

// --- the card frame ------------------------------------------------------------------------

function AppCard({
  icon: I,
  title,
  body,
  illustration,
  sample,
  children,
}: {
  icon: Icon;
  title: string;
  body: string;
  illustration?: SpotName;
  /** A small, decorative UI sample built from real components. */
  sample?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Card className="w-full min-w-0 gap-4 p-(--density-card-p)">
      <div className="flex items-start gap-3">
        <span
          aria-hidden
          className="grid size-10 shrink-0 place-items-center rounded-surface bg-accent text-accent-foreground"
        >
          <I className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="type-h3">{title}</h3>
          <p className="type-small text-muted">{body}</p>
        </div>
        {/* The illustration fills its own w-24 box: on the SVG itself its `w-full` won the
            cascade, so it grew to the card and squeezed the title to a word per line. */}
        {illustration ? (
          <span aria-hidden className="hidden w-24 shrink-0 sm:block">
            <SpotIllustration name={illustration} />
          </span>
        ) : null}
      </div>
      {sample ? (
        <div
          aria-hidden
          className="pointer-events-none space-y-2 rounded-surface border border-separator bg-surface p-3 select-none"
        >
          {sample}
        </div>
      ) : null}
      {children}
    </Card>
  );
}

/** One line of a sample: icon, text, and something at the end (a chip, a shortcut). */
function SampleRow({ icon: I, text, end }: { icon: Icon; text: string; end?: ReactNode }) {
  return (
    <div className="flex items-center gap-2">
      <I aria-hidden className="size-4 shrink-0 text-muted" />
      <span className="type-small min-w-0 flex-1 truncate">{text}</span>
      {end}
    </div>
  );
}

// --- desktop ---------------------------------------------------------------------------------

const DESKTOP_FEATURES = [
  ["menus", Keyboard],
  ["tray", Tray],
  ["notifications", Bell],
  ["schedule", Calendar],
  ["printing", Printer],
  ["files", FloppyDisk],
] as const;

const INSTALLER: Record<
  DesktopInstaller,
  { icon: Icon; label: "console.appsPage.desktop.mac" | "console.appsPage.desktop.windows" }
> = {
  mac: { icon: LogoApple, label: "console.appsPage.desktop.mac" },
  windows: { icon: LogoWindows, label: "console.appsPage.desktop.windows" },
};

const INSTALLER_CTA: Record<DesktopInstaller, AppsPageCta> = {
  mac: APPS_PAGE_CTA.desktopMac,
  windows: APPS_PAGE_CTA.desktopWindows,
};

function DesktopCard({
  platform,
  inDesktopApp,
  click,
}: {
  platform: DesktopPlatform;
  inDesktopApp: boolean;
  click: Click;
}) {
  const { t } = useI18n();
  const state = desktopCardState({ inDesktopApp, version: APP_VERSION, platform });
  return (
    <AppCard
      body={t("console.appsPage.desktop.body")}
      icon={Display}
      sample={
        <>
          <SampleRow
            end={<ShortcutKbd shortcut={SHORTCUTS.palette} />}
            icon={Keyboard}
            text={t("console.appsPage.desktop.sample.search")}
          />
          <SampleRow
            end={<ShortcutKbd shortcut={SHORTCUTS.preferences} />}
            icon={Keyboard}
            text={t("console.appsPage.desktop.sample.preferences")}
          />
          <SampleRow
            end={<AttentionChip status="review" />}
            icon={Bell}
            text={t("console.appsPage.desktop.sample.approvals")}
          />
        </>
      }
      title={t("console.appsPage.desktop.title")}
    >
      <ul
        aria-label={t("console.appsPage.desktop.featuresLabel")}
        className="grid gap-2 sm:grid-cols-2"
      >
        {DESKTOP_FEATURES.map(([id, I]) => (
          <li key={id} className="type-small flex items-start gap-2">
            <I aria-hidden className="mt-0.5 size-4 shrink-0 text-muted" />
            <span>{t(`console.appsPage.desktop.feature.${id}`)}</span>
          </li>
        ))}
      </ul>
      {state.kind === "installed" ? (
        <div className="mt-auto space-y-1">
          <p className="flex items-center gap-2 font-medium">
            <CircleCheck aria-hidden className="size-4 shrink-0 text-success" />
            {t("console.appsPage.desktop.installed")}
          </p>
          <p className="type-caption text-muted">
            {t("console.appsPage.desktop.version", { version: state.version })}
          </p>
        </div>
      ) : (
        <div className="mt-auto space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            {state.offer.primary ? (
              <DownloadLink click={click} installer={state.offer.primary} variant="primary" />
            ) : null}
            {state.offer.secondary.map((installer) => (
              <DownloadLink
                key={installer}
                click={click}
                installer={installer}
                variant={state.offer.primary ? "ghost" : "secondary"}
              />
            ))}
          </div>
          <p className="type-caption text-muted">
            {t(
              state.onPhone
                ? "console.appsPage.desktop.phoneHint"
                : "console.appsPage.desktop.hint",
            )}
          </p>
        </div>
      )}
    </AppCard>
  );
}

function DownloadLink({
  installer,
  variant,
  click,
}: {
  installer: DesktopInstaller;
  variant: "primary" | "secondary" | "ghost";
  click: Click;
}) {
  const { t } = useI18n();
  const { icon: I, label } = INSTALLER[installer];
  return (
    <a
      {...EXTERNAL}
      className={buttonVariants({ variant })}
      href={desktopDownloadUrl()}
      onClick={() => click(INSTALLER_CTA[installer])}
    >
      <I aria-hidden className="size-4" />
      {t(label)}
      <ArrowUpRightFromSquare aria-hidden className="size-3.5 rtl:-scale-x-100" />
    </a>
  );
}

// --- phone -----------------------------------------------------------------------------------

const STORE_ICON: Record<PhonePlatform, Icon> = { ios: LogoApple, android: LogoGooglePlay };
const STORE_CTA: Record<PhonePlatform, AppsPageCta> = {
  ios: APPS_PAGE_CTA.ios,
  android: APPS_PAGE_CTA.android,
};
const AUDIENCES = ["coaches", "families", "athletes"] as const;

/** A QR code of the app smart link (the landing's `/app` sends a phone to its own store). */
function useSmartLinkQr(): string | null {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    QRCode.toDataURL(appLinkUrl(), { margin: 1, width: 192 })
      .then((url) => live && setSrc(url))
      .catch(() => live && setSrc(null));
    return () => {
      live = false;
    };
  }, []);
  return src;
}

function MobileCard({
  platform,
  nav,
  click,
}: {
  platform: DesktopPlatform;
  nav: PlatformHints;
  click: Click;
}) {
  const { t } = useI18n();
  const onPhone = platform === "phone";
  const qr = useSmartLinkQr();
  // On a phone or tablet, its own store first.
  const own = onPhone ? phonePlatform(nav) : null;
  const stores = own ? [own, ...PHONE_PLATFORMS.filter((p) => p !== own)] : [...PHONE_PLATFORMS];
  return (
    <AppCard
      body={t("console.appsPage.mobile.body")}
      icon={Smartphone}
      sample={
        <SampleRow
          end={
            <LifecycleChip label={t("console.appsPage.mobile.sample.chip")} status="published" />
          }
          icon={Bell}
          text={t("console.appsPage.mobile.sample.row")}
        />
      }
      title={t("console.appsPage.mobile.title")}
    >
      <ul aria-label={t("console.appsPage.mobile.whoLabel")} className="space-y-2">
        {AUDIENCES.map((who) => (
          <li key={who} className="type-small flex items-start gap-2">
            <Persons aria-hidden className="mt-0.5 size-4 shrink-0 text-muted" />
            <span>
              <span className="font-semibold">{t(`console.appsPage.mobile.who.${who}`)}</span>
              <span className="text-muted">
                {" · "}
                {t(`console.appsPage.mobile.who.${who}Text`)}
              </span>
            </span>
          </li>
        ))}
      </ul>
      <div className="mt-auto flex flex-wrap items-end gap-4">
        {onPhone ? null : (
          <figure className="space-y-1">
            {qr ? (
              <img
                alt={t("console.appsPage.mobile.qrAlt")}
                className="size-28 rounded-control"
                height={112}
                src={qr}
                width={112}
              />
            ) : (
              <span className="grid size-28 place-items-center rounded-control bg-surface-secondary">
                <QrCode aria-hidden className="size-8 text-muted" />
              </span>
            )}
            <figcaption className="type-caption text-muted">
              {t("console.appsPage.mobile.qrHint")}
            </figcaption>
          </figure>
        )}
        <div className="flex flex-col gap-2">
          {stores.map((p) => {
            const name = t(`console.onb.finish.platform.${p}`);
            const I = STORE_ICON[p];
            return (
              <a
                key={p}
                {...EXTERNAL}
                aria-label={t("console.appsPage.mobile.store", { platform: name })}
                className={clsx(buttonVariants({ variant: "secondary" }), "justify-start")}
                href={phoneAppUrl(p)}
                onClick={() => click(STORE_CTA[p])}
              >
                <I aria-hidden className="size-4" />
                {name}
              </a>
            );
          })}
        </div>
      </div>
    </AppCard>
  );
}

// --- front desk ------------------------------------------------------------------------------

const FRONT_DESK_LINKS = {
  checkIn: { to: FRONT_DESK_PATHS.checkIn, label: "console.appsPage.frontDesk.checkIn" },
  reception: { to: FRONT_DESK_PATHS.reception, label: "console.appsPage.frontDesk.reception" },
  station: { to: FRONT_DESK_PATHS.station, label: "console.appsPage.frontDesk.station" },
  schedule: { to: FRONT_DESK_PATHS.schedule, label: "console.appsPage.frontDesk.schedule" },
} as const;

function FrontDeskCard({ inDesktopApp, click }: { inDesktopApp: boolean; click: Click }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  // The press that opens the station is recorded for this member in this academy (lib/kiosk-lock.ts).
  const owner = stationOwner(useConsoleSession().me);
  // Windows of their own are the Tauri shell's; in the Electron app the schedule is the page.
  const actions = frontDeskActions({
    inDesktopApp,
    ownWindows: isTauriShell(),
    enabled: pathEnabled,
  });
  const link = buttonVariants({ size: "sm", variant: "secondary" });
  // The station and the schedule open as windows of their own inside the desktop app.
  const openWindow = (open: () => Promise<void>) =>
    void open().catch(() => notify.danger(t("console.kiosk.station.openFailed")));
  return (
    <AppCard
      body={t("console.appsPage.frontDesk.body")}
      icon={Persons}
      illustration="primer-kiosk"
      sample={
        <SampleRow
          end={
            <LifecycleChip label={t("console.appsPage.frontDesk.sample.chip")} status="active" />
          }
          icon={Persons}
          text={t("console.appsPage.frontDesk.sample.row")}
        />
      }
      title={t("console.appsPage.frontDesk.title")}
    >
      {actions.length === 0 ? (
        <p className="type-small mt-auto text-muted">{t("console.appsPage.frontDesk.off")}</p>
      ) : (
        <div className="mt-auto space-y-2">
          <div className="flex flex-wrap gap-2">
            {actions.map((action) =>
              action === "stationWindow" ? (
                <Button
                  key={action}
                  size="sm"
                  variant="secondary"
                  onPress={() => {
                    click(APPS_PAGE_CTA.stationWindow);
                    openWindow(() =>
                      openKiosk((path, options) => void navigate(path, options), owner),
                    );
                  }}
                >
                  <Display aria-hidden className="size-4" />
                  {t("console.appsPage.frontDesk.station")}
                </Button>
              ) : action === "scheduleWindow" ? (
                <Button
                  key={action}
                  size="sm"
                  variant="secondary"
                  onPress={() => {
                    click(APPS_PAGE_CTA.scheduleWindow);
                    openWindow(() => openScheduleWindow((path) => void navigate(path)));
                  }}
                >
                  <Calendar aria-hidden className="size-4" />
                  {t("console.appsPage.frontDesk.scheduleWindow")}
                </Button>
              ) : (
                <Link
                  key={action}
                  className={link}
                  to={FRONT_DESK_LINKS[action].to}
                  onClick={() => click(APPS_PAGE_CTA[action])}
                >
                  {t(FRONT_DESK_LINKS[action].label)}
                </Link>
              ),
            )}
          </div>
          {actions.includes("station") || actions.includes("stationWindow") ? (
            <p className="type-caption text-muted">{t("console.appsPage.frontDesk.stationNote")}</p>
          ) : null}
          {actions.includes("schedule") && !inDesktopApp ? (
            <p className="type-caption text-muted">{t("console.appsPage.frontDesk.desktopNote")}</p>
          ) : null}
        </div>
      )}
    </AppCard>
  );
}

// --- signed in everywhere --------------------------------------------------------------------

function EverywhereCard({ inDesktopApp, click }: { inDesktopApp: boolean; click: Click }) {
  const { t } = useI18n();
  return (
    <AppCard
      body={t("console.appsPage.everywhere.body")}
      icon={ShieldCheck}
      illustration="security"
      sample={
        <>
          <SampleRow
            end={
              <LifecycleChip
                label={t("console.appsPage.everywhere.sample.current")}
                status="active"
              />
            }
            icon={Display}
            text={t(
              inDesktopApp
                ? "console.appsPage.desktop.title"
                : "console.appsPage.everywhere.sample.web",
            )}
          />
          <SampleRow
            end={
              <LifecycleChip
                label={t("console.appsPage.everywhere.sample.signedIn")}
                status="active"
              />
            }
            icon={Smartphone}
            text={t("console.appsPage.mobile.title")}
          />
        </>
      }
      title={t("console.appsPage.everywhere.title")}
    >
      <Link
        className={clsx(buttonVariants({ size: "sm", variant: "secondary" }), "mt-auto self-start")}
        to={SESSIONS_PATH}
        onClick={() => click(APPS_PAGE_CTA.sessions)}
      >
        {t("console.appsPage.everywhere.link")}
      </Link>
    </AppCard>
  );
}
