/**
 * New section types of the "apps" area of the 2026-11 redesign: the page `/download` (boards
 * LandDownload, LandDownloadStates and LandAppSection). Each is `{ _type, _key, ...fields }`
 * extending `SectionBase`; mirrored in `apps/studio/schemaTypes/sections/land/apps.ts` and drawn by
 * `apps/web/components/land/sections/apps/`.
 *
 * Download and store links never live in content: they come from the site config (`APP_LINKS`,
 * `STORE_URLS`, `getDownloadLinks`) and the newest desktop release on our download host
 * (`lib/marketing/desktop-release.ts`). Words with `{tokens}` are filled by the site; a translation
 * keeps the tokens. The beta sign-up keeps the existing `appBeta` type (`../core.ts`), its form
 * words in `siteSettings.forms.beta`.
 */
import type { LinkRef, SectionBase } from "../core";
import type { ProductShot, ShipStatus } from "../land";

/** The places Academorix installs. Linux shows only once a release carries a Linux file. */
export type DownloadPlatformId = "mac" | "windows" | "linux" | "ios" | "android";

/** One platform as `/download` names it. */
export interface DownloadPlatform {
  _key?: string;
  platform: DownloadPlatformId;
  /** "Mac", "iPhone and iPad". */
  name: string;
  /** Who it is for, one line. */
  audience: string;
  /** System requirements, one line (after the "Requires" label). */
  requirements: string;
}

/** One way to install the console from a browser: a bold lead and the steps. */
export interface DownloadWebStep {
  _key?: string;
  lead: string;
  text: string;
}

/**
 * One first-launch step. A step for `linux` shows only once a release carries a Linux file (the
 * Mac and Windows steps always show).
 */
export interface DownloadLaunchStep extends DownloadWebStep {
  platform?: "mac" | "windows" | "linux";
}

/**
 * `downloadHub` — the top of `/download`: the hero with a panel for the visitor's own device
 * (known only in the browser), then "Choose your device": a card per desktop platform, the phone
 * apps with the store buttons and a QR code to `/app`, and the console in a browser.
 */
export interface DownloadHubSection extends SectionBase {
  _type: "downloadHub";
  title: string;
  body: string;
  /** The same line naming Linux too: used instead of `body` once a release carries a Linux file. */
  bodyLinux?: string;
  lead: {
    /** `{platform}`. */
    title: string;
    /** While the device is unknown (or has no app, e.g. ChromeOS). */
    fallbackTitle: string;
    fallbackBody: string;
    /** `{version}`, `{date}`: under a desktop platform's title once a release exists. */
    release: string;
    /** After the release line on a Mac. */
    macNote: string;
    /** The chip on a Mac: the app is signed and notarised. */
    macSigned: string;
    /** `{version}` in the label: the release notes. */
    whatsNew: LinkRef;
    /** The quiet link to the cards below. */
    others: string;
  };
  devices: {
    anchor: string;
    eyebrow?: string;
    title: string;
    titleMark?: string;
    lede?: string;
  };
  platforms: DownloadPlatform[];
  /** Desktop button: `{platform}`. */
  download: string;
  comingSoon: string;
  /** A desktop app with no installer yet: opens the beta form on the page. */
  notify: string;
  requirementsLabel: string;
  /** Labels of the two Linux files. */
  appImage: string;
  deb: string;
  phone: {
    title: string;
    audience: string;
    requirements: string;
    /** Under the store buttons. */
    free: string;
    /** Under the QR code. */
    qrCaption: string;
    qrAlt: string;
  };
  web: {
    title: string;
    audience: string;
    body: string;
    steps: DownloadWebStep[];
    /** A line under the steps (Firefox). */
    note?: string;
    /** Opens the console (`console:/`). */
    cta: LinkRef;
  };
}

/**
 * `downloadFiles` — every desktop installer of the newest release with its SHA-256 and a copy
 * button; while no release exists, the `unavailable` line instead.
 */
export interface DownloadFilesSection extends SectionBase {
  _type: "downloadFiles";
  title: string;
  body: string;
  /** `{version}`: the chip beside the head. */
  version: string;
  /** `{date}`. */
  released: string;
  releaseNotes: LinkRef;
  /** `size` heads the size column, shown when the release lists file sizes. */
  columns: { file: string; for: string; size?: string; checksum: string; download: string };
  /** What each kind of file is for. */
  kinds: {
    dmg: string;
    windowsX64: string;
    windowsArm: string;
    appImage: string;
    deb: string;
    mac: string;
    windows: string;
    linux: string;
  };
  /** The row button. */
  downloadLabel: string;
  /** `{file}`: the row button's full name. */
  downloadName: string;
  /** `{file}`: the copy button's name. */
  copyName: string;
  /** Said and shown after a copy. */
  copied: string;
  /** Under the table. */
  fine: string;
  /** Instead of the table while no production release exists. */
  unavailable: string;
}

/** `downloadStart` — what the desktop app adds, beside the first launch, step by step. */
export interface DownloadStartSection extends SectionBase {
  _type: "downloadStart";
  benefitsEyebrow?: string;
  benefitsTitle: string;
  benefits: string[];
  stepsEyebrow?: string;
  stepsTitle: string;
  steps: DownloadLaunchStep[];
}

/** `downloadTour` — install and first launch: the desktop app's screens, two by two, captioned. */
export interface DownloadTourSection extends SectionBase {
  _type: "downloadTour";
  title: string;
  shots: ProductShot[];
}

/** One way to get the app: the shared Academorix app, or the academy's own app in the stores. */
export interface AppOption {
  _key?: string;
  /** Which app the card is about: picks the home-screen drawing (icon and colour). */
  key: "shared" | "own";
  /** The name under the highlighted icon on the drawn home screen ("Academorix", "Elite Sports"). */
  appName: string;
  /** What the drawn home screen shows, for people who cannot see it. */
  homeAlt: string;
  /** Chips over the title: `plan` a plan fact ("Every plan"), `addon` an add-on ("Add-on"). */
  chips?: { _key?: string; kind: "plan" | "addon"; label: string }[];
  /** `coming` or `beta` adds that chip (words from `siteSettings.land.status`). */
  status?: ShipStatus;
  title: string;
  body: string;
  checks: string[];
  /** The terms line: a bold lead ("Included") and a note ("on every plan, free for families"). */
  priceLead: string;
  priceNote: string;
}

/**
 * `appOptions` — two ways families get the app: the free Academorix app every academy has, and
 * the academy's own app in the stores (an add-on). Each card opens on a drawn phone home screen.
 */
export interface AppOptionsSection extends SectionBase {
  _type: "appOptions";
  title: string;
  /** The three neighbouring apps on the drawn home screens ("Calendar", "Mail", "Camera"). */
  homeApps: string[];
  options: AppOption[];
}

/**
 * A card that floats beside the phone while its step is shown (decorative: the step's own words
 * say the same). `place`: beside the phone's start edge, or at the top or bottom of its end edge.
 */
export interface AppFindCallout {
  _key?: string;
  icon: "search" | "palette" | "globe";
  title: string;
  detail: string;
  place: "start" | "end-top" | "end-bottom";
}

/** One step from download to the academy, with the phone screen it shows. */
export interface AppFindStep {
  _key?: string;
  title: string;
  body: string;
  shot: ProductShot;
  /** Cards beside the phone while this step is shown (wide screens only). */
  callouts?: AppFindCallout[];
}

/**
 * `appFind` — from download to your academy: numbered steps beside a phone that shows each step's
 * screen. The steps advance on their own (not under reduced motion) until the visitor picks one.
 */
export interface AppFindSection extends SectionBase {
  _type: "appFind";
  title: string;
  steps: AppFindStep[];
  /** The control that stops and starts the steps advancing on their own. */
  pauseLabel: string;
  playLabel: string;
}

/**
 * `appGet` — "Get the Academorix app": the store buttons beside a card with the QR code to `/app`
 * (which sends a phone to the App Store or Google Play). Links from the site config.
 */
export interface AppGetSection extends SectionBase {
  _type: "appGet";
  title: string;
  body: string;
  qr: {
    title: string;
    body: string;
    /** The address the code opens, printed under it ("academorix.com/app"). */
    url: string;
    alt: string;
  };
}

export type LandAppsSection =
  | DownloadHubSection
  | AppGetSection
  | DownloadFilesSection
  | DownloadStartSection
  | DownloadTourSection
  | AppOptionsSection
  | AppFindSection;
