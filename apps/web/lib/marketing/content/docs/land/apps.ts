/**
 * Documents of the "apps" area in the 2026-11 redesign (part of the local snapshot, the seed of
 * the Sanity dataset). A document here with the same type and slug as an earlier one replaces it.
 *
 * `/download` (canvas v22 boards LandDownload, LandDownloadStates, LandAppSection) replaces
 * `page.download` of `docs/pages.ts`. Its `appDownloads` lead and platforms move into
 * `downloadHub` (hero, the panel for the visitor's device, a card per platform, the phone apps
 * with the store buttons and the QR code, and the browser install that was the `install` feature
 * grid); `desktopDownloads` becomes `downloadFiles` (the release's files with size and SHA-256);
 * the benefits and first launch become `downloadStart`; `appBeta` stays as it was. New: the
 * install and first-launch shots (`downloadTour`), the two ways families get the app
 * (`appOptions`), the store buttons with the QR code (`appGet`) and the steps from download to the
 * academy (`appFind`).
 *
 * Facts follow the code where a board says more: Windows ships unsigned (owner decision in
 * `.github/workflows/desktop-release.yml`; the board's "signed by Figentra Technologies FZ-LLC"
 * lines and its Windows installer shot wait for that decision), and no Linux build is published
 * yet (its card, files, hero words and first-launch step appear by themselves once a release
 * carries one). The branded store app's price is read from the price book; its card keeps the
 * board's "Coming" chip while the add-on is not on sale.
 */
import {
  ACADEMY_PLAN_IDS,
  ACADEMY_PLANS,
  ADD_ONS,
  formatMoney,
  type AcademyPlanId,
  type AddOnId,
} from "@academorix/domain";

import { CONSOLE_HOME_HREF } from "../../../site";
import type { AnyDoc, PageDoc } from "../../schema";

/* ─── Price book reads ──────────────────────────────────────────────────────────────────── */

const NAME = (plan: AcademyPlanId) => ACADEMY_PLANS[plan].name;
const andList = (names: string[]): string =>
  names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
const aed = (minor: number) => formatMoney({ amountMinor: minor, currency: "AED" });

/**
 * The own-app card's terms line, from the price book: the entry price (the first plan that sells
 * it) with its set-up fee and minimum plan, as the board writes it. With no price in the book it
 * names the plans that will sell it.
 */
function ownAppTerms(id: AddOnId): { priceLead: string; priceNote: string } {
  const def = ADD_ONS[id];
  const sold = ACADEMY_PLAN_IDS.filter((p: AcademyPlanId) => def.perPlan[p].kind === "price");
  const first = sold[0];
  const on = first ? def.perPlan[first] : undefined;
  if (on?.kind === "price") {
    const setup = on.setup ? `, plus ${aed(on.setup.AED)} set-up` : "";
    const from = def.minimumPlan ? ` · from the ${NAME(def.minimumPlan)} plan` : "";
    return { priceLead: aed(on.amount.AED), priceNote: `a month${setup}${from}` };
  }
  return {
    priceLead: `On ${andList(sold.map(NAME))}`,
    priceNote: "the price is set when it goes on sale",
  };
}

/* ─── Shots (captured from canvas v22 with scripts/land-shot.mjs) ──────────────────────────── */

const FIND_ALT =
  "The Academorix app on an iPhone: a family finds Elite Sports Academy by its address, signs in and the academy's crest and colours load";
const findShot = (n: number, alt: string) => ({
  frame: "phone" as const,
  src: `/shots/apps/find-step-${n}.webp`,
  width: 963,
  height: 2079,
  alt,
});

const DOWNLOAD: PageDoc = {
  _type: "page",
  _id: "page.download",
  slug: "download",
  path: "/download",
  title: "Download",
  seo: {
    title: "Download Academorix for Mac, Windows, iPhone and Android",
    description:
      "Get the Academorix apps: the console for academy staff on Mac and Windows, and the app for coaches, families and athletes on iPhone, iPad and Android.",
  },
  sections: [
    {
      _type: "downloadHub",
      _key: "hub",
      anchor: "top",
      eyebrow: "Download",
      title: "Academorix on every device",
      titleMark: "every device",
      body: "The console for academy staff on Mac and Windows. The app for coaches, families and athletes on iPhone, iPad and Android. Free to download; you sign in with the account your academy invited.",
      bodyLinux:
        "The console for academy staff on Mac, Windows and Linux. The app for coaches, families and athletes on iPhone, iPad and Android. Free to download; you sign in with the account your academy invited.",
      lead: {
        title: "Get Academorix for {platform}",
        fallbackTitle: "Get the Academorix apps",
        fallbackBody: "Choose your device below. Each app signs in with the same account.",
        release: "Version {version} · {date}",
        macNote: "one download for Apple silicon and Intel",
        macSigned: "Signed and notarised by Apple",
        whatsNew: { label: "What's new in {version}", href: "/resources/changelog" },
        others: "Other devices and files",
      },
      devices: {
        anchor: "all",
        eyebrow: "All downloads",
        title: "Choose your device",
        lede: "Each app signs in with the same account.",
      },
      platforms: [
        {
          _key: "mac",
          platform: "mac",
          name: "Mac",
          audience: "The console for academy staff",
          requirements: "macOS 10.13 or later, on Apple silicon or Intel.",
        },
        {
          _key: "windows",
          platform: "windows",
          name: "Windows",
          audience: "The console for academy staff",
          requirements: "Windows 10 or 11, 64-bit (x64 or Arm).",
        },
        {
          _key: "linux",
          platform: "linux",
          name: "Linux",
          audience: "The console for academy staff",
          requirements:
            "A 64-bit distribution from 2022 or later. AppImage for any, .deb for Debian and Ubuntu.",
        },
        {
          _key: "ios",
          platform: "ios",
          name: "iPhone and iPad",
          audience: "For coaches, families and athletes",
          requirements: "iOS or iPadOS 16.4 or later.",
        },
        {
          _key: "android",
          platform: "android",
          name: "Android",
          audience: "For coaches, families and athletes",
          requirements: "Android 7.0 or later.",
        },
      ],
      download: "Download for {platform}",
      comingSoon: "Coming soon",
      notify: "Email me when it's ready",
      requirementsLabel: "Requires",
      appImage: "AppImage",
      deb: ".deb",
      phone: {
        title: "iPhone, iPad and Android",
        audience: "For coaches, families and athletes",
        requirements: "iOS or iPadOS 16.4 or later, or Android 7.0 or later.",
        free: "Free for families and athletes.",
        qrCaption: "Scan to get the app",
        qrAlt: "QR code that opens academorix.com/app: the App Store or Google Play on your phone",
      },
      web: {
        title: "No download needed",
        audience: "The console in any modern browser",
        body: "Open app.academorix.com and install it from the browser: it opens in its own window, like an app. Sign in first, then:",
        steps: [
          {
            _key: "chrome",
            lead: "Chrome or Edge:",
            text: "choose Install in the address bar, then Install",
          },
          { _key: "safari-mac", lead: "Safari on a Mac:", text: "File, then Add to Dock" },
          {
            _key: "safari-ios",
            lead: "Safari on iPhone or iPad:",
            text: "Share, then Add to Home Screen",
          },
        ],
        note: "If Firefox offers no install option on your computer, use Chrome, Edge or Safari, or keep the console in a pinned tab.",
        cta: { label: "Open the console", href: CONSOLE_HOME_HREF },
      },
    },
    {
      _type: "downloadFiles",
      _key: "desktop",
      anchor: "desktop",
      eyebrow: "Desktop",
      title: "The console on your desktop",
      body: "The same console as the web, in its own window, with automatic updates. Check a download against its SHA-256 checksum before you install it.",
      version: "Version {version}",
      released: "Released {date}",
      releaseNotes: { label: "Release notes", href: "/resources/changelog" },
      columns: {
        file: "File",
        for: "For",
        size: "Size",
        checksum: "SHA-256",
        download: "Download",
      },
      kinds: {
        dmg: "Mac, Apple silicon and Intel",
        windowsX64: "Windows, x64 (also runs on Arm)",
        windowsArm: "Windows on Arm",
        appImage: "Linux, any distribution",
        deb: "Linux, Debian and Ubuntu",
        mac: "Mac",
        windows: "Windows",
        linux: "Linux",
      },
      downloadLabel: "Download",
      downloadName: "Download {file}",
      copyName: "Copy the SHA-256 checksum of {file}",
      copied: "Copied",
      fine: "Every file comes from downloads.academorix.com. The Mac app is signed with our Apple Developer ID and notarised by Apple. The Windows installer is not code signed yet.",
      unavailable:
        "The desktop app for Mac and Windows is coming soon as a direct download from this page. Until then, the console works in any modern browser.",
    },
    {
      _type: "downloadStart",
      _key: "start",
      anchor: "first-launch",
      benefitsEyebrow: "In the app",
      benefitsTitle: "What you get in the app",
      benefits: [
        "Notifications the moment a session moves, a payment lands or a message arrives.",
        "One click from your dock or taskbar, and you stay signed in.",
        "Updates install themselves, so every computer runs the latest version.",
        "The front-desk check-in station, full screen, with a barcode scanner.",
      ],
      stepsEyebrow: "Your first launch",
      stepsTitle: "Installed in a minute",
      steps: [
        {
          _key: "mac",
          platform: "mac",
          lead: "Mac:",
          text: "open the download and drag Academorix to Applications. It opens like any other app.",
        },
        {
          _key: "windows",
          platform: "windows",
          lead: "Windows:",
          text: "run the installer. It is not code signed yet, so Windows may warn about an unknown publisher: choose More info, then Run anyway.",
        },
        {
          _key: "linux",
          platform: "linux",
          lead: "Linux:",
          text: "make the AppImage executable and open it, or install the .deb with your software centre.",
        },
        {
          _key: "sign-in",
          lead: "Sign in",
          text: "with the email or phone your academy invited. The app opens your browser to confirm it is you, once.",
        },
      ],
    },
    {
      _type: "downloadTour",
      _key: "tour",
      anchor: "install",
      eyebrow: "Install and first launch",
      title: "From download to your academy in a minute",
      lede: "What staff see on a Mac and on the first day with the app.",
      shots: [
        {
          frame: "window",
          src: "/shots/apps/install-mac.webp",
          width: 1600,
          height: 1020,
          url: "Academorix 1.4.2",
          alt: "The Mac disk image: drag Academorix to Applications",
          caption:
            "On a Mac, drag the app to Applications. It is notarised, so it opens straight away.",
        },
        {
          frame: "window",
          src: "/shots/apps/first-launch.webp",
          width: 1600,
          height: 1020,
          url: "Academorix",
          alt: "First launch: Welcome to Academorix, with Sign in in your browser and Skip",
          caption: "The first launch says hello in under five seconds, and you can skip it.",
        },
        {
          frame: "window",
          src: "/shots/apps/sign-in-wait.webp",
          width: 1600,
          height: 1020,
          url: "Academorix",
          alt: "Waiting for the browser to confirm the sign-in, with Open the browser again and Cancel",
          caption: "Sign-in happens in your browser, once; the app waits and says so.",
        },
        {
          frame: "browser",
          src: "/shots/apps/sign-in-browser.webp",
          width: 1600,
          height: 1020,
          url: "app.academorix.com",
          alt: "The browser asks Mariam Saleh to open the desktop app on this Mac",
          caption: "The browser shows who is signing in before it hands over to the app.",
        },
        {
          frame: "window",
          src: "/shots/apps/update-ready.webp",
          width: 1600,
          height: 1020,
          url: "Academorix · Elite Sports Academy",
          alt: "The console in the desktop app with a notice: version 1.4.3 is ready, Restart now",
          caption: "Updates download by themselves and wait for a restart that suits you.",
        },
        {
          frame: "window",
          src: "/shots/apps/offline.webp",
          width: 1600,
          height: 1020,
          url: "Academorix · Elite Sports Academy",
          alt: "The desktop app offline: the console as it was at 16:32, read only, with Try again",
          caption:
            "With no connection, the app keeps the last console on screen, read only, and tries again.",
        },
      ],
    },
    {
      _type: "appOptions",
      _key: "options",
      anchor: "family-app",
      eyebrow: "Get the app",
      title: "One app for every family",
      titleMark: "family",
      lede: "Families download the free Academorix app, find your academy and see your crest and colours. Or give your academy an app of its own in the stores.",
      homeApps: ["Calendar", "Mail", "Camera"],
      options: [
        {
          _key: "shared",
          key: "shared",
          appName: "Academorix",
          homeAlt: "A phone home screen with the Academorix app icon",
          chips: [{ _key: "plan", kind: "plan", label: "Every plan" }],
          title: "The Academorix app",
          body: "One app in the stores. Families search for your academy, sign in, and your crest and colours load.",
          checks: [
            "Your crest and colours inside the app",
            "Coaches, families and athletes in one app",
            "A member of two academies switches in one tap",
          ],
          priceLead: "Included",
          priceNote: "on every plan, free for families",
        },
        {
          _key: "own",
          key: "own",
          appName: "Elite Sports",
          homeAlt: "A phone home screen with the academy's own app icon, Elite Sports",
          chips: [{ _key: "addon", kind: "addon", label: "Add-on" }],
          status: "coming",
          title: "Your academy's own app",
          body: "Your academy's name and crest on the home screen, with its own App Store and Google Play pages.",
          checks: [
            "Your name and icon under the app",
            "Your own store pages, in English, Arabic and Russian",
            "Store accounts in your academy's name",
          ],
          ...ownAppTerms("branded_app"),
        },
      ],
    },
    {
      _type: "appGet",
      _key: "get",
      anchor: "get-the-app",
      title: "Get the Academorix app",
      body: "For iPhone, iPad and Android. Your academy sends you its address or an invite link.",
      qr: {
        title: "Scan with your phone",
        body: "Opens the App Store or Google Play, whichever your phone uses.",
        url: "academorix.com/app",
        alt: "QR code that opens academorix.com/app: the App Store or Google Play on your phone",
      },
    },
    {
      _type: "appFind",
      _key: "find",
      anchor: "find",
      tone: "muted",
      eyebrow: "Find your academy",
      title: "From download to your academy in a minute",
      titleMark: "academy",
      pauseLabel: "Pause the steps",
      playLabel: "Play the steps",
      steps: [
        {
          _key: "download",
          title: "Download the free app",
          body: "From the App Store or Google Play. Families never pay for it.",
          shot: findShot(
            1,
            "The Academorix app's first screen: schedule and payments in one place, with Get started and Find my academy",
          ),
        },
        {
          _key: "find",
          title: "Find your academy",
          body: "Type the academy's address, or open the invite link from its email.",
          shot: findShot(
            2,
            "Find your academy: elitesports.academorix.com typed in, and Elite Sports Academy found",
          ),
          callouts: [
            {
              _key: "address",
              icon: "search",
              title: "Found by its address",
              detail: "elitesports.academorix.com",
              place: "start",
            },
            {
              _key: "languages",
              icon: "globe",
              title: "English, Arabic and Russian",
              detail: "Right to left included",
              place: "end-bottom",
            },
          ],
        },
        {
          _key: "sign-in",
          title: "Sign in",
          body: "By email or phone number, or with Apple or Google.",
          shot: findShot(
            3,
            "Signing in to Elite Sports Academy by email, by phone number, with Apple or with Google",
          ),
        },
        {
          _key: "look",
          title: "Your academy's look loads",
          body: "Crest, colours and the family's week, in English, Arabic or Russian.",
          shot: findShot(4, FIND_ALT),
          callouts: [
            {
              _key: "crest",
              icon: "palette",
              title: "Crest and colours load",
              detail: "Only for this academy",
              place: "end-top",
            },
          ],
        },
      ],
    },
    {
      _type: "appBeta",
      _key: "beta",
      anchor: "beta",
      eyebrow: "Beta",
      title: "Join the app beta",
      titleMark: "beta",
      body: "We're testing the apps with our first academies. Join the beta and we'll email you an invitation: TestFlight on iPhone and iPad, Google Play testing on Android. Choose Mac or Windows and we'll email you the day the desktop app is ready.",
      points: [
        "Free for families and athletes",
        "Sign in with the account your academy invited you with",
        "Tell us what works and what doesn't. We read every report.",
      ],
    },
  ],
};

export const DOCS: AnyDoc[] = [DOWNLOAD];
