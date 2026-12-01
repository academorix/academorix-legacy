/**
 * The academy website revamp (sites revamp, 15 Nov 2026): the Website editor's news posts, the
 * Assistant's drafts and scheduled publishing, the booking form settings, publishable widget keys
 * and saved widgets, the site's pictures, the coaches' own answers, a preview of a document that is
 * not saved, the Results switches of a team, and an organisation's website hub.
 *
 * Served by `marketing` (`/marketing/site/…`), `competition` (`/competition/…/site`) and `tenancy`
 * (`/organizations/:id/website-hub`). Tenant and scope always come from the session; every write
 * carries an idempotency key. Views carry the server's decisions (`canManage`, `editable`,
 * `canEdit`), so no screen recomputes a permission.
 */
import type {
  Iso,
  OrgHubSaveInput,
  OrgHubSettingsWire,
  SavedWidgetKind,
  SavedWidgetSettings,
  SavedWidgetsWire,
  SavedWidgetWire,
  SiteAssistantDraftListWire,
  SiteAssistantDraftWire,
  SiteDocumentV2,
  SiteFormSettings,
  SiteImagePeople,
  SiteLocale,
  SiteNewsListWire,
  SiteNewsPostInput,
  SiteNewsPostWire,
  SiteScheduleViewWire,
  SiteSocialService,
  SiteVideoService,
  SiteVisibilityInput,
  SiteVisibilityWire,
  WidgetCheckWire,
  WidgetConnectionWire,
  WidgetConnectPreviewWire,
  WidgetKeyKind,
  WidgetKeysWire,
  WidgetKeyWire,
  WidgetUsageWire,
} from "@academorix/domain";

import type { Idempotent } from "../idempotency";
import type { SitePreviewView } from "./marketing";

// ───────────────────────────── the site's pictures ─────────────────────────────

/** A picture's widths: being checked and made, ready, or failed (the file service's answer). */
export type SiteImageState = "checking" | "ready" | "failed";

/** A picture registered for the website (`services/academorix/comms/marketing/src/modules/site/actions/site-images.action.ts`). */
export interface SiteImageView {
  /** `img_…`: what the draft names. */
  key: string;
  people: SiteImagePeople;
  /** The athletes tagged (`ath_…`); editors only, never public. */
  athletes: readonly string[];
  width: number | null;
  height: number | null;
  state: SiteImageState;
  removed: "unused" | "withdrawn" | null;
  /** "Checked at save: N of M" for a picture of athletes; null when none is tagged. */
  consent: { shown: number; tagged: number } | null;
}

export interface SiteImageDeclarationInput {
  people: SiteImagePeople;
  /** Every athlete in the picture when `people` is "athletes" (at most 40). */
  athletes?: readonly string[];
}

// ───────────────────────────── link blocks and downloads (wave 3f) ─────────────────────────────

/**
 * The picture of a video or post block, copied by the server into the site's pictures
 * (`site-links.ts`): put `image.key` in the section's `image` with its description.
 */
export interface SiteLinkPictureView {
  image: SiteImageView;
  /** The link's service: "youtube" | "vimeo" | "instagram" | "facebook" | "x" | "tiktok" | "linkedin". */
  service: SiteVideoService | SiteSocialService;
  /** The video's title as its service gives it (a suggestion for the block's title), or null. */
  title: string | null;
}

/** A website PDF (a download section's file, `site-downloads.ts`). */
export interface SiteDownloadView {
  /** `dl_…`: what the draft names. */
  key: string;
  /** The file name the visitor saves. */
  name: string;
  /** The size once scanned clean; null before. */
  bytes: number | null;
  state: "checking" | "ready" | "failed";
  /** Deleted after 30 days unused. */
  removed: boolean;
  /** When the PDF was added (ISO instant) and by whom (a name as identity has it now; null when unknown). */
  addedAt: Iso;
  addedByName: string | null;
  /** When it was removed from the website (ISO instant) and by whom; null while it is in use. */
  removedAt: Iso | null;
  removedByName: string | null;
}

// ───────────────────────────── booking forms ─────────────────────────────

export interface SiteFormProgramme {
  ref: string;
  label: string;
  place: string | null;
  trialDates: number;
  full: boolean;
}

export interface SiteFormPerson {
  userId: string;
  name: string;
}

/** `GET /marketing/site/forms` (canvas EditorForms). */
export interface SiteFormSettingsView {
  settings: SiteFormSettings;
  smsReady: boolean;
  /** The verified text message provider (`unifonic`, `twilio`), or null. */
  smsProvider: string | null;
  programmes: readonly SiteFormProgramme[];
  /**
   * True when the academy's registration form is on (Settings, Forms): a Register form section needs
   * it, the panel says "Register needs your registration form" otherwise.
   */
  registerReady: boolean;
  /** "Enrolment team · 3": the members who work leads. */
  team: readonly SiteFormPerson[];
  /** "Add someone": staff who may get the notice. */
  people: readonly SiteFormPerson[];
  updatedAt: Iso | null;
}

// ───────────────────────────── results (competition) ─────────────────────────────

/** One team as the Results section and the team's page see it. */
export interface TeamSiteView {
  teamId: string;
  name: string;
  sportKey: string;
  ageGroup: string;
  showResults: boolean;
  /** Always true for an under-9 team (it cannot be turned off). */
  hideScores: boolean;
  underNine: boolean;
  competition: string | null;
  format: string | null;
  matches: number;
  editable: boolean;
  updatedAt: Iso | null;
  /** The coach who enters the score (head coach first); null when none. */
  coach: { userId: string; name: string } | null;
}

// ───────────────────────────── coaches ─────────────────────────────

/** A chosen coach's own answer to "Show me on the academy website" (the editor's chips). */
export interface SiteCoachAnswer {
  ref: string;
  /** true "Shown", false "Said no", null "Asked, waiting". */
  shows: boolean | null;
  answeredAt: Iso | null;
}

export interface SiteRevampApi {
  // news posts (canvas SiteNewsMore, `site-news.ts`)
  listSiteNews(): Promise<SiteNewsListWire>;
  siteNewsPost(id: string): Promise<SiteNewsPostWire>;
  createSiteNews(input: Idempotent & { post: SiteNewsPostInput }): Promise<SiteNewsPostWire>;
  saveSiteNews(
    input: Idempotent & { id: string; version: number; post: SiteNewsPostInput },
  ): Promise<SiteNewsPostWire>;
  /** Publish now, or at `at` (a schedule within a year). */
  publishSiteNews(
    input: Idempotent & { id: string; version: number; at: string | null },
  ): Promise<SiteNewsPostWire>;
  unpublishSiteNews(input: Idempotent & { id: string; version: number }): Promise<SiteNewsPostWire>;
  deleteSiteNews(input: Idempotent & { id: string }): Promise<{ deleted: boolean }>;

  // the Assistant's drafts (canvas EditorAssistant, `site-assistant.ts`)
  siteAssistantDrafts(): Promise<SiteAssistantDraftListWire>;
  draftSiteSection(
    input: Idempotent & { pageId: string; sectionId: string; locale: SiteLocale; ask: string },
  ): Promise<SiteAssistantDraftWire>;
  draftSiteTranslation(
    input: Idempotent & { pageId: string; locale: SiteLocale },
  ): Promise<SiteAssistantDraftWire>;
  placeSiteDraft(input: Idempotent & { id: string }): Promise<SiteAssistantDraftWire>;
  approveSiteDraft(
    input: Idempotent & { id: string; readerLocale: string | null },
  ): Promise<SiteAssistantDraftWire>;
  discardSiteDraft(input: Idempotent & { id: string }): Promise<SiteAssistantDraftWire>;

  // scheduled publishing (canvas EditorSchedule, `site-schedule.ts`)
  siteSchedule(): Promise<SiteScheduleViewWire>;
  setSiteSchedule(
    input: Idempotent & { runAt: string; version: number },
  ): Promise<SiteScheduleViewWire>;
  includeInSiteSchedule(input: Idempotent & { version: number }): Promise<SiteScheduleViewWire>;
  cancelSiteSchedule(input: Idempotent): Promise<SiteScheduleViewWire>;
  restoreSiteSchedule(input: Idempotent & { id: string }): Promise<SiteScheduleViewWire>;

  // who sees the website (Website → Visibility, `site-visibility.ts`): coming soon, password,
  // live, maintenance. The password is sent once and never comes back (`hasPassword` only).
  siteVisibility(): Promise<SiteVisibilityWire>;
  saveSiteVisibility(input: Idempotent & SiteVisibilityInput): Promise<SiteVisibilityWire>;

  // booking form settings (canvas EditorForms, `site-forms.ts`)
  siteFormSettings(): Promise<SiteFormSettingsView>;
  /** A PUT of the whole settings: naturally idempotent (the server takes no key). */
  saveSiteFormSettings(settings: SiteFormSettings): Promise<SiteFormSettingsView>;

  // publishable widget keys, Check my site and usage (canvas EmbedKeys / EmbedUsage)
  listWidgetKeys(): Promise<WidgetKeysWire>;
  createWidgetKey(
    input: Idempotent & { name: string; kind: WidgetKeyKind; sites: readonly string[] },
  ): Promise<WidgetKeyWire>;
  /** Add or remove one allowed site. */
  changeWidgetKeySites(
    input: Idempotent & { id: string; add: string | null; remove: string | null },
  ): Promise<WidgetKeyWire>;
  rotateWidgetKey(input: Idempotent & { id: string; grace: boolean }): Promise<WidgetKeyWire>;
  /** Needs a fresh second factor (`step_up_required`): retry with the same key after it. */
  revokeWidgetKey(
    input: Idempotent & { id: string; reason: string | null },
  ): Promise<WidgetKeysWire>;
  dismissWidgetHost(input: Idempotent & { id: string; host: string }): Promise<WidgetKeyWire>;
  checkWidgetPage(url: string): Promise<WidgetCheckWire>;
  widgetUsage(days: 7 | 30): Promise<WidgetUsageWire>;

  // connecting a WordPress plugin or a Shopify app (boards EmbedWordPress / EmbedShopify,
  // `site-widget-connect.ts`, apps/academorix/help/src/internal/integrations/connect-contract.md): the approval page and Disconnect
  /** What the approval page asks before Allow (read-only; the code in the address is the capability). */
  previewWidgetConnect(code: string): Promise<WidgetConnectPreviewWire>;
  /** Allow: a new key whose allowed site is the shop's address (or the shop's existing connection). */
  approveWidgetConnect(
    input: Idempotent & { code: string; showApproverName?: boolean },
  ): Promise<WidgetConnectionWire>;
  /** Cancel: the plugin's poll then reads "declined". */
  declineWidgetConnect(input: Idempotent & { code: string }): Promise<{ declined: boolean }>;
  /** Remove the shop's address from the key it made (a key left with no site is stopped). */
  disconnectWidgetConnection(input: Idempotent & { id: string }): Promise<WidgetKeysWire>;

  // saved widgets (canvas EmbedSetup step 6, the Widgets tab, `site-widgets.ts`)
  listSavedWidgets(): Promise<SavedWidgetsWire>;
  createSavedWidget(
    input: Idempotent & { name: string; widget: SavedWidgetKind; settings: SavedWidgetSettings },
  ): Promise<SavedWidgetWire>;
  saveSavedWidget(
    input: Idempotent & {
      id: string;
      name: string;
      widget: SavedWidgetKind;
      settings: SavedWidgetSettings;
    },
  ): Promise<SavedWidgetWire>;
  deleteSavedWidget(input: Idempotent & { id: string }): Promise<{ deleted: boolean }>;

  // the site's pictures (content contract §2, `site-images.ts`)
  listSiteImages(): Promise<{ images: readonly SiteImageView[] }>;
  /** Register an uploaded `site_image` file (the caller's own upload) for the website. */
  registerSiteImage(
    input: Idempotent & SiteImageDeclarationInput & { fileId: string },
  ): Promise<SiteImageView>;
  updateSiteImage(
    input: Idempotent & SiteImageDeclarationInput & { key: string },
  ): Promise<SiteImageView>;
  /** A 5-minute link to one width of a picture, for the editor's own thumbnails. */
  siteImagePreviewUrl(key: string, width: number): Promise<{ url: string; expiresAt: Iso }>;
  /**
   * Copy the picture of a video (YouTube, Vimeo) or social post link into the site's pictures,
   * with who is in it; the same link again reuses the copy (`failed_precondition` when the
   * service gives no picture: upload one instead).
   */
  copySiteLinkPicture(
    input: Idempotent & SiteImageDeclarationInput & { kind: "video" | "social"; url: string },
  ): Promise<SiteLinkPictureView>;

  // the site's PDFs (download sections, `site-downloads.ts`)
  listSiteDownloads(): Promise<{ downloads: readonly SiteDownloadView[] }>;
  /** Register an uploaded `site_download` PDF (the caller's own upload) with the name visitors save. */
  registerSiteDownload(
    input: Idempotent & { fileId: string; name: string },
  ): Promise<SiteDownloadView>;

  // the chosen coaches' own answers (the CoachConsent chips)
  siteCoachAnswers(refs: readonly string[]): Promise<{ answers: readonly SiteCoachAnswer[] }>;

  /** A frame handle for a document that is NOT saved (Start's template preview; 5 minutes). */
  mintSitePreviewDocument(token: string, document: SiteDocumentV2): Promise<SitePreviewView>;

  // results: a team's two website switches (decision 06-E, canvas EditorResults)
  siteResultTeams(): Promise<{ teams: readonly TeamSiteView[] }>;
  teamSite(teamId: string): Promise<TeamSiteView>;
  saveTeamSite(
    input: Idempotent & { teamId: string; showResults: boolean; hideScores: boolean },
  ): Promise<TeamSiteView>;

  // an organisation's website hub (board SiteOrgHub)
  orgSiteHub(organizationId: string): Promise<OrgHubSettingsWire>;
  saveOrgSiteHub(
    input: Idempotent & OrgHubSaveInput & { organizationId: string },
  ): Promise<OrgHubSettingsWire>;
}
