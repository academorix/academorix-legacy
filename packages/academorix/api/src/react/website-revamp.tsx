import type {
  OrgHubSaveInput,
  OrgHubSettingsWire,
  SavedWidgetKind,
  SavedWidgetSettings,
  SavedWidgetsWire,
  SiteAssistantDraftWire,
  SiteDocumentV2,
  SiteFormSettings,
  SiteLocale,
  SiteNewsListWire,
  SiteNewsPostInput,
  SiteNewsPostWire,
  SiteScheduleViewWire,
  SiteVisibilityInput,
  SiteVisibilityWire,
  WidgetConnectionWire,
  WidgetKeyKind,
  WidgetKeysWire,
  WidgetKeyWire,
} from "@academorix/domain";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { withIdempotencyKey } from "../endpoint-registry";
import { newIdempotencyKey } from "../core/idempotency";
import type {
  SiteDownloadView,
  SiteImageDeclarationInput,
  SiteImageView,
  SiteLinkPictureView,
  TeamSiteView,
} from "../comms/site-revamp";
import { useApi } from "./api-context";

/*
 * The academy website revamp's hooks (sites revamp, 15 Nov 2026), over `SiteRevampApi`
 * (src/comms/site-revamp.ts). Moved here from the console's local `*-api.tsx` files under the same names, so
 * a screen swaps its import only. The server checks `sites.builder` / `sites.widgets` and the
 * permission on every call; these hooks never decide either.
 *
 *   news posts        useSiteNews, useSiteNewsPost, useCreateSiteNews, useSaveSiteNews,
 *                     usePublishSiteNews, useUnpublishSiteNews, useDeleteSiteNews
 *   the Assistant     useSiteAssistantDrafts, useDraftSiteSection, useDraftSiteTranslation,
 *                     usePlaceSiteDraft, useApproveSiteDraft, useDiscardSiteDraft
 *   scheduling        useSiteSchedule, useSetSiteSchedule, useIncludeInSiteSchedule,
 *                     useCancelSiteSchedule, useRestoreSiteSchedule
 *   visibility        useSiteVisibility, useSaveSiteVisibility (coming soon, password, live,
 *                     maintenance; the password is sent once and never read back)
 *   booking forms     useSiteFormSettings, useSaveSiteFormSettings
 *   widget keys       useWidgetKeys, useWidgetUsage, useCreateWidgetKey, useChangeWidgetKeySites,
 *                     useDismissWidgetHost, useRotateWidgetKey, useRevokeWidgetKey,
 *                     revokeAttemptKey, useCheckWidgetPage
 *   connect           useWidgetConnectPreview, useApproveWidgetConnect, useDeclineWidgetConnect,
 *                     useDisconnectWidgetConnection (a WordPress plugin or Shopify app's shop)
 *   saved widgets     useSavedWidgets, useCreateSavedWidget, useSaveSavedWidget, useDeleteSavedWidget
 *   pictures          useSiteImages, useRegisterSiteImage, useUpdateSiteImage, useSiteImagePreviewUrl,
 *                     useCopySiteLinkPicture (a video's or post's picture, copied by the server)
 *   downloads         useSiteDownloads, useRegisterSiteDownload
 *   coaches           useSiteCoachAnswers
 *   previews          useMintSitePreviewDocument (a frame handle for a document not saved)
 *   results           useSiteResultTeams, useTeamSite, useSaveTeamSite
 *   organisation hub  useOrgSiteHub, useSaveOrgSiteHub
 *
 * Every write carries an idempotency key (`withIdempotencyKey`). The website's keys sit under
 * "marketing", so a site publish refreshes them; the results keys sit under "competition".
 */

export const newsKeys = {
  list: ["marketing", "site-news"] as const,
  post: (id: string) => ["marketing", "site-news", id] as const,
};

export const extrasKeys = {
  drafts: ["marketing", "site-assistant-drafts"] as const,
  schedule: ["marketing", "site-schedule"] as const,
};

export const formsKeys = { settings: ["marketing", "site-forms"] as const };

export const visibilityKeys = { view: ["marketing", "site-visibility"] as const };

const USAGE = ["marketing", "widget-usage"] as const;

export const widgetKeyQueries = {
  keys: ["marketing", "widget-keys"] as const,
  usage: (days: 7 | 30) => [...USAGE, days] as const,
};

export const connectQueries = {
  preview: (code: string) => ["marketing", "widget-connect", code] as const,
};

export const savedWidgetKeys = { list: ["marketing", "site-widgets"] as const };

export const siteImageKeys = {
  list: ["marketing", "site-images"] as const,
  url: (key: string, width: number) => ["marketing", "site-image-url", key, width] as const,
};

export const siteDownloadKeys = { list: ["marketing", "site-downloads"] as const };

export const coachAnswerKeys = {
  answers: (refs: readonly string[]) =>
    ["marketing", "site-coach-answers", refs.join(",")] as const,
};

export const resultsKeys = {
  teams: ["competition", "site-teams"] as const,
  team: (teamId: string) => ["competition", "site-team", teamId] as const,
  all: ["competition"] as const,
};

export const orgHubKeys = {
  hub: (organizationId: string) => ["tenancy", "org-site-hub", organizationId] as const,
};

/** The console's name for one team's website switches (competition's wire). */
export type TeamSite = TeamSiteView;

// --- news posts ------------------------------------------------------------------------------------

/** Every post of the academy's website, newest change first. */
export function useSiteNews(enabled = true) {
  const api = useApi();
  return useQuery({
    queryKey: newsKeys.list,
    queryFn: () => api.listSiteNews(),
    enabled,
    refetchOnWindowFocus: false,
    retry: false,
  });
}

/** One post with its body (the post editor); `null` id = nothing to read. */
export function useSiteNewsPost(id: string | null) {
  const api = useApi();
  return useQuery({
    queryKey: newsKeys.post(id ?? ""),
    queryFn: () => api.siteNewsPost(id!),
    enabled: !!id,
    refetchOnWindowFocus: false,
    retry: false,
  });
}

/** The list with one post put back in its place (or added first), so the panel shows it at once. */
function withPost(list: SiteNewsListWire | undefined, post: SiteNewsPostWire) {
  if (!list) return list;
  const rest = list.posts.filter((p) => p.id !== post.id);
  return { ...list, posts: [post, ...rest] };
}

function usePostWrite<I extends object>(
  call: (input: I & { idempotencyKey: string }) => Promise<SiteNewsPostWire>,
) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: I) => call(withIdempotencyKey(input)),
    onSuccess: (post: SiteNewsPostWire) =>
      qc.setQueryData<SiteNewsListWire | undefined>(newsKeys.list, (l) => withPost(l, post)),
    onSettled: () => qc.invalidateQueries({ queryKey: newsKeys.list }),
  });
}

export const useCreateSiteNews = () => {
  const api = useApi();
  return usePostWrite<{ post: SiteNewsPostInput }>((i) => api.createSiteNews(i));
};

export const useSaveSiteNews = () => {
  const api = useApi();
  return usePostWrite<{ id: string; version: number; post: SiteNewsPostInput }>((i) =>
    api.saveSiteNews(i),
  );
};

/** Publish now, or at `at` (the academy's chosen time as ISO; within a year). */
export const usePublishSiteNews = () => {
  const api = useApi();
  return usePostWrite<{ id: string; version: number; at?: string | null }>((i) =>
    api.publishSiteNews({ ...i, at: i.at ?? null }),
  );
};

export const useUnpublishSiteNews = () => {
  const api = useApi();
  return usePostWrite<{ id: string; version: number }>((i) => api.unpublishSiteNews(i));
};

/** Delete a post (a live one leaves the site at once). */
export function useDeleteSiteNews() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.deleteSiteNews(withIdempotencyKey({ id })),
    onSuccess: (_r, id) =>
      qc.setQueryData<SiteNewsListWire | undefined>(newsKeys.list, (l) =>
        l ? { ...l, posts: l.posts.filter((p) => p.id !== id) } : l,
      ),
    onSettled: () => qc.invalidateQueries({ queryKey: newsKeys.list }),
  });
}

// --- the Assistant's drafts ------------------------------------------------------------------------

/** Open and placed Assistant drafts. */
export function useSiteAssistantDrafts(enabled = true) {
  const api = useApi();
  return useQuery({
    queryKey: extrasKeys.drafts,
    queryFn: () => api.siteAssistantDrafts(),
    enabled,
    refetchOnWindowFocus: false,
    retry: false,
  });
}

function useDraftWrite<I extends object>(
  call: (input: I & { idempotencyKey: string }) => Promise<SiteAssistantDraftWire>,
) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: I) => call(withIdempotencyKey(input)),
    onSettled: () => qc.invalidateQueries({ queryKey: extrasKeys.drafts }),
  });
}

export const useDraftSiteSection = () => {
  const api = useApi();
  return useDraftWrite<{ pageId: string; sectionId: string; locale: SiteLocale; ask: string }>(
    (i) => api.draftSiteSection(i),
  );
};

export const useDraftSiteTranslation = () => {
  const api = useApi();
  return useDraftWrite<{ pageId: string; locale: SiteLocale }>((i) => api.draftSiteTranslation(i));
};

export const usePlaceSiteDraft = () => {
  const api = useApi();
  return useDraftWrite<{ id: string }>((i) => api.placeSiteDraft(i));
};

/** Approve a draft; `readerLocale` records a native read when the console is in that language. */
export const useApproveSiteDraft = () => {
  const api = useApi();
  return useDraftWrite<{ id: string; readerLocale: string | null }>((i) => api.approveSiteDraft(i));
};

export const useDiscardSiteDraft = () => {
  const api = useApi();
  return useDraftWrite<{ id: string }>((i) => api.discardSiteDraft(i));
};

// --- scheduled publishing --------------------------------------------------------------------------

/** The waiting (or last) scheduled publish, the drift and the recent history. */
export function useSiteSchedule(enabled = true) {
  const api = useApi();
  return useQuery({
    queryKey: extrasKeys.schedule,
    queryFn: () => api.siteSchedule(),
    enabled,
    // The drift follows the draft: read again every half minute while the editor is open.
    refetchInterval: 30_000,
    retry: false,
  });
}

function useScheduleWrite<I extends object>(
  call: (input: I & { idempotencyKey: string }) => Promise<SiteScheduleViewWire>,
) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: I) => call(withIdempotencyKey(input)),
    onSuccess: (view: SiteScheduleViewWire) => qc.setQueryData(extrasKeys.schedule, view),
  });
}

export const useSetSiteSchedule = () => {
  const api = useApi();
  return useScheduleWrite<{ runAt: string; version: number }>((i) => api.setSiteSchedule(i));
};
export const useIncludeInSiteSchedule = () => {
  const api = useApi();
  return useScheduleWrite<{ version: number }>((i) => api.includeInSiteSchedule(i));
};
export const useCancelSiteSchedule = () => {
  const api = useApi();
  return useScheduleWrite<Record<string, never>>((i) => api.cancelSiteSchedule(i));
};
export const useRestoreSiteSchedule = () => {
  const api = useApi();
  return useScheduleWrite<{ id: string }>((i) => api.restoreSiteSchedule(i));
};

// --- booking form settings -------------------------------------------------------------------------

export function useSiteFormSettings() {
  const api = useApi();
  return useQuery({
    queryKey: formsKeys.settings,
    queryFn: () => api.siteFormSettings(),
    retry: false,
  });
}

/** Save the whole settings (a PUT; the answer replaces the cached view). */
export function useSaveSiteFormSettings() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (settings: SiteFormSettings) => api.saveSiteFormSettings(settings),
    onSuccess: (view) => qc.setQueryData(formsKeys.settings, view),
  });
}

// --- who sees the website (Website → Visibility) ------------------------------------------------------

/** The mode, whether a password is set (never the password), the end time and the contact. */
export function useSiteVisibility(enabled = true) {
  const api = useApi();
  return useQuery({
    queryKey: visibilityKeys.view,
    queryFn: () => api.siteVisibility(),
    enabled,
    retry: false,
    refetchOnWindowFocus: false,
  });
}

/** Change who sees the website (the answer replaces the cached view). */
export function useSaveSiteVisibility() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: SiteVisibilityInput) => api.saveSiteVisibility(withIdempotencyKey(input)),
    onSuccess: (view: SiteVisibilityWire) => qc.setQueryData(visibilityKeys.view, view),
  });
}

// --- publishable widget keys -----------------------------------------------------------------------

/** The academy's keys (working and old), the limits and whether this person may manage them. */
export function useWidgetKeys(enabled = true) {
  const api = useApi();
  return useQuery({
    queryKey: widgetKeyQueries.keys,
    queryFn: () => api.listWidgetKeys(),
    enabled,
    retry: false,
    refetchOnWindowFocus: false,
  });
}

/** Views and requests by site and by widget for the last 7 or 30 days. */
export function useWidgetUsage(days: 7 | 30, enabled = true) {
  const api = useApi();
  return useQuery({
    queryKey: widgetKeyQueries.usage(days),
    queryFn: () => api.widgetUsage(days),
    enabled,
    retry: false,
    refetchOnWindowFocus: false,
  });
}

/** A key put back in the list (or added), so the screens show it at once. */
function withKey(list: WidgetKeysWire | undefined, key: WidgetKeyWire): WidgetKeysWire | undefined {
  if (!list) return list;
  const at = list.keys.findIndex((k) => k.id === key.id);
  const keys = at < 0 ? [...list.keys, key] : list.keys.map((k) => (k.id === key.id ? key : k));
  return { ...list, keys };
}

function useKeyWrite<I extends object>(
  call: (input: I & { idempotencyKey: string }) => Promise<WidgetKeyWire>,
) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: I) => call(withIdempotencyKey(input)),
    onSuccess: (key: WidgetKeyWire) =>
      qc.setQueryData<WidgetKeysWire | undefined>(widgetKeyQueries.keys, (l) => withKey(l, key)),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: widgetKeyQueries.keys });
      void qc.invalidateQueries({ queryKey: USAGE });
    },
  });
}

export const useCreateWidgetKey = () => {
  const api = useApi();
  return useKeyWrite<{ name: string; kind: WidgetKeyKind; sites?: readonly string[] }>((i) =>
    api.createWidgetKey({ ...i, sites: i.sites ?? [] }),
  );
};

export const useChangeWidgetKeySites = () => {
  const api = useApi();
  return useKeyWrite<{ id: string; add?: string; remove?: string }>((i) =>
    api.changeWidgetKeySites({ ...i, add: i.add ?? null, remove: i.remove ?? null }),
  );
};

export const useDismissWidgetHost = () => {
  const api = useApi();
  return useKeyWrite<{ id: string; host: string }>((i) => api.dismissWidgetHost(i));
};

export const useRotateWidgetKey = () => {
  const api = useApi();
  return useKeyWrite<{ id: string; grace: boolean }>((i) => api.rotateWidgetKey(i));
};

/**
 * Revoke (also "Stop it now"). The caller keeps the same idempotency key for a retry after
 * "Confirm it's you" (`revokeAttemptKey`), so the revoke runs once however often it is sent.
 */
export function useRevokeWidgetKey() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (i: { id: string; reason?: string; idempotencyKey: string }) =>
      api.revokeWidgetKey({ ...i, reason: i.reason ?? null }),
    onSuccess: (list: WidgetKeysWire) => qc.setQueryData(widgetKeyQueries.keys, list),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: widgetKeyQueries.keys });
      void qc.invalidateQueries({ queryKey: USAGE });
    },
  });
}

/** A fresh idempotency key for one revoke (kept across its "Confirm it's you" retry). */
export const revokeAttemptKey: () => string = newIdempotencyKey;

/** "Check my site": our server opens the page and looks for the code. */
export function useCheckWidgetPage() {
  const api = useApi();
  return useMutation({ mutationFn: (url: string) => api.checkWidgetPage(url) });
}

// --- connecting a plugin or an app -----------------------------------------------------------------

/**
 * What the approval page asks before Allow, from the request code in its address. Not cached: the
 * answer changes as the request is answered or runs out.
 */
export function useWidgetConnectPreview(code: string | null, enabled = true) {
  const api = useApi();
  return useQuery({
    queryKey: connectQueries.preview(code ?? ""),
    queryFn: () => api.previewWidgetConnect(code ?? ""),
    enabled: enabled && !!code,
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: false,
  });
}

function useConnectWrite<R, X extends object = object>(
  call: (input: { code: string; idempotencyKey: string } & X) => Promise<R>,
) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { code: string } & X) => call(withIdempotencyKey(input)),
    onSettled: (_r, _e, input) => {
      void qc.invalidateQueries({ queryKey: widgetKeyQueries.keys });
      void qc.invalidateQueries({ queryKey: connectQueries.preview(input.code) });
    },
  });
}

/**
 * Allow: the shop's address goes on a new key (the answer is the connection). `showApproverName`
 * is the approver's own choice to show their name to the shop's side (off unless ticked).
 */
export const useApproveWidgetConnect = () => {
  const api = useApi();
  return useConnectWrite<WidgetConnectionWire, { showApproverName?: boolean }>((i) =>
    api.approveWidgetConnect(i),
  );
};

/** Cancel on the approval page. */
export const useDeclineWidgetConnect = () => {
  const api = useApi();
  return useConnectWrite((i) => api.declineWidgetConnect(i));
};

/** Disconnect on a connected card: the shop's address leaves its key (`id` is the key's id). */
export function useDisconnectWidgetConnection() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { id: string }) =>
      api.disconnectWidgetConnection(withIdempotencyKey(input)),
    onSuccess: (list: WidgetKeysWire) => qc.setQueryData(widgetKeyQueries.keys, list),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: widgetKeyQueries.keys });
      void qc.invalidateQueries({ queryKey: USAGE });
    },
  });
}

// --- saved widgets ---------------------------------------------------------------------------------

/** The academy's saved widgets (the Widgets tab's rows), newest change first. */
export function useSavedWidgets(enabled = true) {
  const api = useApi();
  return useQuery({
    queryKey: savedWidgetKeys.list,
    queryFn: () => api.listSavedWidgets(),
    enabled,
    retry: false,
    refetchOnWindowFocus: false,
  });
}

function useSavedWidgetWrite<I extends object, R>(
  call: (input: I & { idempotencyKey: string }) => Promise<R>,
) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: I) => call(withIdempotencyKey(input)),
    onSettled: () => qc.invalidateQueries({ queryKey: savedWidgetKeys.list }),
  });
}

interface SavedWidgetInput {
  name: string;
  widget: SavedWidgetKind;
  settings: SavedWidgetSettings;
}

export const useCreateSavedWidget = () => {
  const api = useApi();
  return useSavedWidgetWrite<SavedWidgetInput, unknown>((i) => api.createSavedWidget(i));
};

export const useSaveSavedWidget = () => {
  const api = useApi();
  return useSavedWidgetWrite<SavedWidgetInput & { id: string }, unknown>((i) =>
    api.saveSavedWidget(i),
  );
};

export const useDeleteSavedWidget = () => {
  const api = useApi();
  return useSavedWidgetWrite<{ id: string }, unknown>((i) => api.deleteSavedWidget(i));
};

/** The saved widgets list type, for screens that read the cached answer. */
export type SavedWidgetsView = SavedWidgetsWire;

// --- the site's pictures ---------------------------------------------------------------------------

/** The site's pictures, newest first (removed ones too, so the editor can say why). */
export function useSiteImages(enabled = true) {
  const api = useApi();
  return useQuery({
    queryKey: siteImageKeys.list,
    queryFn: () => api.listSiteImages(),
    enabled,
    retry: false,
    refetchOnWindowFocus: false,
  });
}

function useImageWrite<I extends object>(
  call: (input: I & { idempotencyKey: string }) => Promise<SiteImageView>,
) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: I) => call(withIdempotencyKey(input)),
    onSettled: () => qc.invalidateQueries({ queryKey: siteImageKeys.list }),
  });
}

/** Register the caller's uploaded `site_image` file, with who is in it. */
export const useRegisterSiteImage = () => {
  const api = useApi();
  return useImageWrite<SiteImageDeclarationInput & { fileId: string }>((i) =>
    api.registerSiteImage(i),
  );
};

/** Change who is in a picture (the site follows at once). */
export const useUpdateSiteImage = () => {
  const api = useApi();
  return useImageWrite<SiteImageDeclarationInput & { key: string }>((i) => api.updateSiteImage(i));
};

/**
 * Copy the picture of a video or post link into the site's pictures (the server fetches it once,
 * under its guard), with who is in it. The answer's `image.key` goes in the section's `image`.
 */
export const useCopySiteLinkPicture = () => {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (
      input: SiteImageDeclarationInput & { kind: "video" | "social"; url: string },
    ): Promise<SiteLinkPictureView> => api.copySiteLinkPicture(withIdempotencyKey(input)),
    onSettled: () => qc.invalidateQueries({ queryKey: siteImageKeys.list }),
  });
};

// --- downloads -------------------------------------------------------------------------------------

/** The site's PDFs, newest first (removed ones too). */
export function useSiteDownloads(enabled = true) {
  const api = useApi();
  return useQuery({
    queryKey: siteDownloadKeys.list,
    queryFn: () => api.listSiteDownloads(),
    enabled,
    retry: false,
    refetchOnWindowFocus: false,
  });
}

/** Register the caller's uploaded `site_download` PDF with the name visitors save. */
export const useRegisterSiteDownload = () => {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { fileId: string; name: string }): Promise<SiteDownloadView> =>
      api.registerSiteDownload(withIdempotencyKey(input)),
    onSettled: () => qc.invalidateQueries({ queryKey: siteDownloadKeys.list }),
  });
};

/** A 5-minute link to one width of a picture, for the editor's thumbnail. */
export function useSiteImagePreviewUrl(key: string | null, width = 480) {
  const api = useApi();
  return useQuery({
    queryKey: siteImageKeys.url(key ?? "", width),
    queryFn: () => api.siteImagePreviewUrl(key!, width),
    enabled: !!key,
    retry: false,
    // The link lives 5 minutes; read a new one a little before.
    staleTime: 240_000,
    gcTime: 240_000,
  });
}

// --- coaches' own answers --------------------------------------------------------------------------

/** The chosen coaches' own answers ("Shown", "Asked, waiting", "Said no"). */
export function useSiteCoachAnswers(refs: readonly string[], enabled = true) {
  const api = useApi();
  return useQuery({
    queryKey: coachAnswerKeys.answers(refs),
    queryFn: () => api.siteCoachAnswers(refs),
    enabled: enabled && refs.length > 0,
    retry: false,
  });
}

// --- a preview of a document that is not saved -----------------------------------------------------

/** A frame handle (`/~preview/<handle>/…`) for a document not saved, with the held preview token. */
export function useMintSitePreviewDocument() {
  const api = useApi();
  return useMutation({
    mutationFn: (i: { token: string; document: SiteDocumentV2 }) =>
      api.mintSitePreviewDocument(i.token, i.document),
  });
}

// --- results (competition) -------------------------------------------------------------------------

/** The active teams the member sees, with their website switches (the section's list). */
export function useSiteResultTeams(enabled = true) {
  const api = useApi();
  return useQuery({
    queryKey: resultsKeys.teams,
    queryFn: () => api.siteResultTeams(),
    enabled,
    retry: false,
    refetchOnWindowFocus: false,
  });
}

/** One team's website switches (the team's page). */
export function useTeamSite(teamId: string | null) {
  const api = useApi();
  return useQuery({
    queryKey: resultsKeys.team(teamId ?? ""),
    queryFn: () => api.teamSite(teamId!),
    enabled: !!teamId,
    retry: false,
  });
}

/** Change a team's two switches; both reads refresh after. */
export function useSaveTeamSite() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (i: { teamId: string; showResults: boolean; hideScores: boolean }) =>
      api.saveTeamSite(withIdempotencyKey(i)),
    onSuccess: (next: TeamSiteView) => {
      qc.setQueryData(resultsKeys.team(next.teamId), next);
      qc.setQueryData<{ teams: readonly TeamSiteView[] }>(resultsKeys.teams, (old) =>
        old ? { teams: old.teams.map((t) => (t.teamId === next.teamId ? next : t)) } : old,
      );
    },
    onSettled: () => qc.invalidateQueries({ queryKey: resultsKeys.all }),
  });
}

// --- an organisation's website hub -----------------------------------------------------------------

/** The hub's settings panel for an organisation the member belongs to. */
export function useOrgSiteHub(organizationId: string | null) {
  const api = useApi();
  return useQuery({
    queryKey: orgHubKeys.hub(organizationId ?? ""),
    queryFn: () => api.orgSiteHub(organizationId!),
    enabled: !!organizationId,
    retry: false,
  });
}

/** Save (and publish or take down) the hub; the answer replaces the cached panel. */
export function useSaveOrgSiteHub() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (i: OrgHubSaveInput & { organizationId: string }) =>
      api.saveOrgSiteHub(withIdempotencyKey(i)),
    onSuccess: (view: OrgHubSettingsWire, i) =>
      qc.setQueryData(orgHubKeys.hub(i.organizationId), view),
  });
}
