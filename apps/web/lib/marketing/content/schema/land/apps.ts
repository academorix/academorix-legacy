/**
 * New section types of the "apps" area of the 2026-11 redesign (`/download`, board LandAppSection).
 * Each is `{ _type, _key, ...fields }` extending `SectionBase`; mirrored in
 * `apps/studio/schemaTypes/sections/land/apps.ts` and drawn by
 * `apps/web/components/land/sections/apps/`.
 *
 * The page's existing types keep theirs (`appDownloads`, `appBeta`, `desktopDownloads` in
 * `../core.ts`). Download and store links never live in content: they come from the site config
 * (`APP_LINKS`, `getDownloadLinks`). Add-on terms are written from the price book.
 */
import type { LinkRef, SectionBase } from "../core";
import type { ProductShot, ShipStatus } from "../land";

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
 * `appGet` — the store row: the App Store and Google Play buttons (links from the site config) and,
 * on a computer, a QR code to `/app`. While neither store is linked it offers the beta instead.
 */
export interface AppGetSection extends SectionBase {
  _type: "appGet";
  title: string;
  body: string;
  /** Beside the QR code. */
  qrTitle: string;
  qrBody: string;
  /** The short address the QR code opens, as printed ("academorix.com/app"). */
  qrUrl: string;
  /** Alt text of the QR code. */
  qrAlt: string;
  /** Shown while neither store is linked yet. */
  betaBody: string;
  /** The action while neither store is linked: the beta form on the page (`#beta`). */
  beta: LinkRef;
}

/** One step from download to the academy, with the phone screen it shows. */
export interface AppFindStep {
  _key?: string;
  title: string;
  body: string;
  shot: ProductShot;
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

export type LandAppsSection = AppOptionsSection | AppGetSection | AppFindSection;
