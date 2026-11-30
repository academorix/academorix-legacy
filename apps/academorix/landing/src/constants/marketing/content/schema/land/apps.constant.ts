/**
 * New section types of the "apps" area of the 2026-11 redesign: the page `/download` (canvas
 * v43 boards LandDownload and LandDownloadStates). Each is `{ _type, _key, ...fields }`
 * extending `SectionBase`; mirrored in `apps/academorix/cms/src/constants/schema-types/sections/land/apps.constant.ts` and drawn by
 * `apps/academorix/landing/src/components/land/sections/apps/`.
 *
 * Download and store links never live in content: they come from the site config (`APP_LINKS`,
 * `STORE_URLS`, `getDownloadLinks`) and the newest desktop release on our download host
 * (`src/functions/marketing/desktop-release.function.ts`). Words with `{tokens}` are filled by the site; a translation
 * keeps the tokens. The beta sign-up keeps the existing `appBeta` type (`../core.constant.ts`), its form
 * words in `siteSettings.forms.beta`.
 */
import type { LinkRef, SectionBase } from "../core.constant";
import type { ProductShot } from "../land.constant";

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
  /**
   * The hero's picture (board LandDownload): the console fragment in its window and the app on
   * the phone, cut by the hero's edge, with the store buttons under them.
   */
  art?: { console: ProductShot; phone: ProductShot };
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

export type LandAppsSection =
  | DownloadHubSection
  | DownloadFilesSection
  | DownloadStartSection
  | DownloadTourSection;
