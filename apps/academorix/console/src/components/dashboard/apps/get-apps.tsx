import { useTrack } from "@academorix/analytics/react";
import { useDismissals, useMySignInHistory } from "@academorix/api/react";
import {
  ArrowUpRightFromSquare,
  Display,
  LogoApple,
  LogoGooglePlay,
  QrCode,
  Smartphone,
  Xmark,
} from "@gravity-ui/icons";
import { Button, Card } from "@heroui/react";
import { useEffect, useState, type ReactNode } from "react";
import { useLocation } from "react-router";

import {
  appBannerDue,
  desktopRowShown,
  dismissAppBanner,
  isPhoneBrowser,
  PHONE_PLATFORMS,
  phonePlatform,
  readAppBannerDismissal,
  signedInOnApp,
  type PhonePlatform,
} from "@/functions/app-promo.function";
import { isDesktop } from "@/functions/desktop-env.function";
import { useI18n } from "@/components/i18n/i18n";
import {
  appLinkUrl,
  desktopDownloadUrl,
  desktopInstallerPublished,
  phoneAppUrl,
} from "@/functions/landing.function";
import { ExternalMark } from "@/components/platform/external-link";

import { getAppsRead, type FirstRunCard } from "../studio/first-run-model";

/*
 * "Get the apps" (owner decision 2026-11-11): the phone app from the stores and the desktop app
 * as a direct download. One block, `AppLinks`, is shown in the help panel (also opened from the
 * account menu), on both onboarding finish pages and in the dashboard card; a phone's browser
 * gets the slim `AppBanner` instead. Clicks send the catalogued `click` event with a fixed
 * target id: no person, no academy.
 */

/** Where a block sits, for the `click` event's `area`. */
type Area = "help" | "onboarding" | "dashboard" | "banner";

const STORE_LOGO = { ios: LogoApple, android: LogoGooglePlay } as const;
const EXTERNAL = "noopener noreferrer";

/** One QR per platform, each to the app smart link: a phone lands in its own store. */
function useAppQrCodes(): Partial<Record<PhonePlatform, string>> {
  const [codes, setCodes] = useState<Partial<Record<PhonePlatform, string>>>({});
  useEffect(() => {
    let live = true;
    // The QR library loads only when the codes are drawn: the shell imports this file for the
    // phone banner, and the console's first load must not carry it.
    void import("qrcode")
      .then(({ default: QRCode }) =>
        Promise.all(
          PHONE_PLATFORMS.map(
            async (p) =>
              [p, await QRCode.toDataURL(phoneAppUrl(p), { margin: 1, width: 160 })] as const,
          ),
        ),
      )
      .then((r) => live && setCodes(Object.fromEntries(r)))
      .catch(() => live && setCodes({}));
    return () => {
      live = false;
    };
  }, []);
  return codes;
}

/** One QR code to the app smart link: a phone that scans it lands in its own store. */
function useAppLinkQr(): string | null {
  const [code, setCode] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void import("qrcode")
      .then(({ default: QRCode }) => QRCode.toDataURL(appLinkUrl(), { margin: 1, width: 192 }))
      .then((url) => live && setCode(url))
      .catch(() => live && setCode(null));
    return () => {
      live = false;
    };
  }, []);
  return code;
}

/** The desktop row is offered only for a published installer, never inside the desktop app. */
const showDesktopRow = () =>
  desktopRowShown({ inDesktopApp: isDesktop(), installerPublished: desktopInstallerPublished() });

/**
 * The store buttons with a QR code each (hidden on a phone, where the button is enough), then
 * the desktop download. The desktop link goes to the landing's download page, which holds the
 * installer links; it shows only once an installer is published (ACA-2627), never inside the
 * desktop app.
 */
export function AppLinks({ area }: { area: Area }): ReactNode {
  const { t } = useI18n();
  const track = useTrack();
  const codes = useAppQrCodes();
  return (
    <div className="space-y-4">
      <section className="space-y-2">
        <h3 className="type-label flex items-center gap-1.5 text-muted">
          <Smartphone aria-hidden className="size-4" />
          {t("console.apps.phone")}
        </h3>
        <ul className="flex flex-wrap gap-4">
          {PHONE_PLATFORMS.map((p) => {
            const name = t(`console.onb.finish.platform.${p}`);
            const Logo = STORE_LOGO[p];
            return (
              <li key={p} className="flex flex-col items-start gap-2">
                {codes[p] ? (
                  <img
                    alt={t("console.onb.finish.qrAltPlatform", { platform: name })}
                    className="hidden size-24 rounded-control bg-white p-1 sm:block"
                    src={codes[p]}
                  />
                ) : (
                  <span className="hidden size-24 place-items-center rounded-control bg-surface-secondary sm:grid">
                    <QrCode aria-hidden className="size-8 text-muted" />
                  </span>
                )}
                <a
                  aria-label={t(`console.apps.store.${p}`)}
                  className="button button--secondary button--sm min-h-11 sm:min-h-0"
                  data-testid={`get-app-${p}`}
                  href={phoneAppUrl(p)}
                  rel={EXTERNAL}
                  target="_blank"
                  onClick={() => track("click", { target: `get_apps.${p}`, area })}
                >
                  <Logo aria-hidden className="size-4" />
                  {name}
                </a>
              </li>
            );
          })}
        </ul>
        <p className="type-caption hidden text-muted sm:block">{t("console.apps.phoneHint")}</p>
      </section>
      {showDesktopRow() ? (
        <section className="space-y-2">
          <h3 className="type-label flex items-center gap-1.5 text-muted">
            <Display aria-hidden className="size-4" />
            {t("console.apps.desktop")}
          </h3>
          <p className="type-small text-muted">{t("console.apps.desktopHint")}</p>
          <a
            className="inline-flex min-h-11 items-center gap-1.5 rounded-control type-small font-semibold text-link underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-focus sm:min-h-0"
            data-testid="get-app-desktop"
            href={desktopDownloadUrl()}
            rel={EXTERNAL}
            target="_blank"
            onClick={() => track("click", { target: "get_apps.desktop", area })}
          >
            {t("console.apps.desktopLink")}
            <ArrowUpRightFromSquare aria-hidden className="size-3.5 rtl:-scale-x-100" />
          </a>
        </section>
      ) : null}
    </div>
  );
}

/**
 * "Get the apps" on the finish pages (ACA-2627, ui.md 5c): one centred QR code to the app link
 * (hidden on a phone, where the buttons are enough), the two stores as plain text buttons, and the
 * desktop row only once an installer is published.
 */
export function FinishApps({ area }: { area: Area }): ReactNode {
  const { t } = useI18n();
  const track = useTrack();
  const qr = useAppLinkQr();
  const newTab = t("console.parts.external.newTab");
  return (
    <div className="flex flex-col items-center gap-3 text-center">
      {qr ? (
        <img
          alt={t("console.onb.finish.qrAlt")}
          className="hidden size-32 rounded-control bg-white p-1.5 sm:block"
          src={qr}
        />
      ) : (
        <span className="hidden size-32 place-items-center rounded-control bg-surface-secondary sm:grid">
          <QrCode aria-hidden className="size-8 text-muted" />
        </span>
      )}
      <p className="type-caption hidden max-w-xs text-muted sm:block">
        {t("console.apps.phoneHint")}
      </p>
      <ul className="flex flex-wrap justify-center gap-2">
        {PHONE_PLATFORMS.map((p) => (
          <li key={p}>
            <a
              className="button button--secondary button--sm min-h-11 gap-2 sm:min-h-0"
              data-testid={`finish-app-${p}`}
              href={phoneAppUrl(p)}
              rel={EXTERNAL}
              target="_blank"
              onClick={() => track("click", { target: `get_apps.${p}`, area })}
            >
              {t(`console.apps.store.${p}`)}
              <ExternalMark />
              <span className="sr-only">{newTab}</span>
            </a>
          </li>
        ))}
      </ul>
      {showDesktopRow() ? (
        <p className="type-small flex flex-wrap items-center justify-center gap-x-2 text-muted">
          <Display aria-hidden className="size-4" />
          {t("console.apps.desktop")}
          <a
            className="inline-flex min-h-11 items-center gap-1.5 rounded-control font-semibold text-link outline-none focus-visible:ring-2 focus-visible:ring-focus sm:min-h-0"
            data-testid="finish-app-desktop"
            href={desktopDownloadUrl()}
            rel={EXTERNAL}
            target="_blank"
            onClick={() => track("click", { target: "get_apps.desktop", area })}
          >
            {t("console.apps.desktopLink")}
            <ExternalMark />
            <span className="sr-only">{newTab}</span>
          </a>
        </p>
      ) : null}
    </div>
  );
}

const CARD_ID = "promo:get-apps";

/**
 * The dashboard's "Get the apps" card, for staff whose recent sign-ins (the server's own list)
 * show no native-app sign-in. Never in the desktop app (they have it) or on a phone (the banner
 * speaks there). Dismissed, it stays closed for the person on every device (`ui.dismissals`).
 * A desktop-app sign-in can't be told from a browser one, so the card shows until dismissed.
 *
 * A first-run card (`first-run-model.ts`): whether it is there is decided once, from answered
 * reads, before the dashboard's body paints; it never pops in after (a slow answer shows on the
 * next visit). Once painted it leaves only when the person dismisses it.
 */
export function useGetAppsCard(): FirstRunCard {
  const dismissals = useDismissals();
  const history = useMySignInHistory();
  return {
    id: "get-apps",
    read: getAppsRead({
      elsewhere: isDesktop() || isPhoneBrowser(),
      dismissalsReady: dismissals.ready,
      dismissed: dismissals.isDismissed(CARD_ID),
      historyPending: history.isPending,
      signedInOnApp: signedInOnApp(history.data?.pages.flatMap((p) => p.items) ?? []),
    }),
    render: () => <GetAppsCard />,
  };
}

function GetAppsCard(): ReactNode {
  const { t } = useI18n();
  const dismissals = useDismissals();
  if (dismissals.isDismissed(CARD_ID)) return null;
  return (
    <Card aria-label={t("console.apps.card.label")} className="mb-4" data-testid="get-apps-card">
      <Card.Header className="flex-row items-start justify-between gap-2">
        <div className="space-y-1">
          <Card.Title>{t("console.apps.title")}</Card.Title>
          <Card.Description>{t("console.apps.body")}</Card.Description>
        </div>
        <Button
          isIconOnly
          aria-label={t("console.apps.card.dismiss")}
          size="sm"
          variant="ghost"
          onPress={() => void dismissals.dismiss(CARD_ID)}
        >
          <Xmark aria-hidden />
        </Button>
      </Card.Header>
      <Card.Content>
        <AppLinks area="dashboard" />
      </Card.Content>
    </Card>
  );
}

/** Running from the Home Screen / as an installed app: the person already chose how to open it. */
const standalone = (): boolean =>
  typeof window !== "undefined" &&
  (window.matchMedia?.("(display-mode: standalone)").matches === true ||
    (navigator as { standalone?: boolean }).standalone === true);

/** Whether the phone-app tip is due: a phone's browser, not the installed app, not dismissed lately. */
export function appTipDue(): boolean {
  if (!isPhoneBrowser() || isDesktop() || standalone()) return false;
  const at = readAppBannerDismissal();
  return at !== undefined && appBannerDue(at, Date.now());
}

/**
 * A slim banner when the console is opened in a phone's browser: the native app, one tap to its
 * store. It lives in the signed-in shell, so the sign-in pages never show it; onboarding is left
 * alone too. Dismissed, it stays away for 30 days on this browser.
 */
export function AppBanner({ inCard = false }: { inCard?: boolean } = {}): ReactNode {
  const { t } = useI18n();
  const track = useTrack();
  const { pathname } = useLocation();
  const [due, setDue] = useState(appTipDue);
  if (!due || pathname.startsWith("/onboarding")) return null;
  return (
    <aside
      aria-label={t("console.apps.banner.label")}
      className={
        inCard
          ? "flex items-center gap-2 rounded-surface border border-separator bg-surface py-1.5 ps-3 pe-1"
          : "flex items-center gap-2 border-b border-separator bg-surface py-1.5 ps-4 pe-2"
      }
      data-testid="app-banner"
    >
      <Smartphone aria-hidden className="size-4 shrink-0 text-muted" />
      <p className="type-small min-w-0 flex-1">{t("console.apps.banner.body")}</p>
      <a
        className="button button--primary button--sm shrink-0"
        href={phoneAppUrl(phonePlatform())}
        rel={EXTERNAL}
        onClick={() => track("click", { target: "get_apps.banner", area: "banner" })}
      >
        {t("console.apps.banner.open")}
      </a>
      <Button
        isIconOnly
        aria-label={t("console.apps.banner.dismiss")}
        className="size-11 shrink-0"
        size="sm"
        variant="ghost"
        onPress={() => {
          dismissAppBanner();
          setDue(false);
        }}
      >
        <Xmark aria-hidden className="size-4" />
      </Button>
    </aside>
  );
}
