import type {
  SavedWidgetsWire,
  SiteDocumentV2,
  SiteFormSettings,
  SiteNewsListWire,
  SiteNewsPostWire,
  WidgetKeysWire,
  WidgetKeyWire,
} from "@academorix/domain";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import type { EndpointSpec } from "../endpoint-registry";
import {
  useCancelSiteScheduleMutation,
  useChangeWidgetKeySitesMutation,
  useCreateSiteNewsMutation,
  useCreateWidgetKeyMutation,
  useDeleteSiteNewsMutation,
  useDisconnectWidgetConnectionMutation,
  useDismissWidgetHostMutation,
  useIncludeInSiteScheduleMutation,
  usePublishSiteNewsMutation,
  useRestoreSiteScheduleMutation,
  useRevokeWidgetKeyMutation,
  useRotateWidgetKeyMutation,
  useSaveSiteNewsMutation,
  useSaveTeamSiteMutation,
  useSaveOrgSiteHubMutation,
  useSaveSiteVisibilityMutation,
  useSetSiteScheduleMutation,
  useSiteCoachAnswersFor,
  useUnpublishSiteNewsMutation,
} from "../generated/hooks/website-revamp";
import { endpointKeys } from "../generated/query-keys";
import { newIdempotencyKey } from "../idempotency";
import type { TeamSiteView } from "../comms/site-revamp";
import { useApi } from "./api-context";
import { useEndpointQuery } from "./endpoint-hooks";

/*
 * The academy website revamp's hooks (sites revamp, 15 Nov 2026), over `SiteRevampApi`
 * (src/core/comms/site-revamp.ts). Moved here from the console's local `*-api.tsx` files under the same names, so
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
 * Generated (ACA-183): the reads and the plain writes come from `generated/hooks/website-revamp.ts`
 * (`pnpm gen:hooks`; resources "websiteRevamp", "websiteResults" and "orgSiteHub" in
 * services/endpoints.json, the "website-revamp" domain of hooks.config.json). The website's keys sit
 * under "marketing", so a site publish refreshes them; the results keys sit under "competition", the
 * hub's under "tenancy". A write adds its idempotency key and refreshes its resource's roots.
 *
 * The writes below only add the screen's own cache work to the generated write (an answer put into
 * the list it belongs to, so it shows before the refresh brings the same thing): generated
 * `onSuccess`. A hand-written write that took its input in another shape keeps it (`mutate(id)`).
 *
 * Stays here, with its reason:
 *   - `useSaveSiteFormSettings`, `useCheckWidgetPage`, `useMintSitePreviewDocument`: the server
 *     takes no idempotency key for them (a settings PUT, a page check, a preview handle), so they
 *     cannot go through a generated write.
 *   - `useWidgetConnectPreview`: a POST that reads (the approval page's question), not cached.
 *   - `useSiteImagePreviewUrl`: the client takes two arguments (the key and a width).
 *   - `useSiteCoachAnswers`: adds the empty-list guard to the generated read.
 */

const newsKey = () => endpointKeys.websiteRevamp.siteNews();
const scheduleKey = () => endpointKeys.websiteRevamp.siteSchedule();
const formsKey = () => endpointKeys.websiteRevamp.siteFormSettings();
const visibilityKey = () => endpointKeys.websiteRevamp.siteVisibility();
const widgetKeysKey = () => endpointKeys.websiteRevamp.widgetKeys();
const teamKey = (teamId: string) => endpointKeys.websiteRevamp.teamSite(teamId);
const teamsKey = () => endpointKeys.websiteRevamp.siteResultTeams();

/** The console's name for one team's website switches (competition's wire). */
export type TeamSite = TeamSiteView;

export {
  useApproveSiteDraftMutation as useApproveSiteDraft,
  useApproveWidgetConnectMutation as useApproveWidgetConnect,
  useCopySiteLinkPictureMutation as useCopySiteLinkPicture,
  useCreateSavedWidgetMutation as useCreateSavedWidget,
  useDeclineWidgetConnectMutation as useDeclineWidgetConnect,
  useDeleteSavedWidgetMutation as useDeleteSavedWidget,
  useDiscardSiteDraftMutation as useDiscardSiteDraft,
  useDraftSiteSectionMutation as useDraftSiteSection,
  useDraftSiteTranslationMutation as useDraftSiteTranslation,
  useOrgSiteHub,
  usePlaceSiteDraftMutation as usePlaceSiteDraft,
  useRegisterSiteDownloadMutation as useRegisterSiteDownload,
  useRegisterSiteImageMutation as useRegisterSiteImage,
  useSaveSavedWidgetMutation as useSaveSavedWidget,
  useSavedWidgets,
  useSiteAssistantDrafts,
  useSiteDownloads,
  useSiteFormSettings,
  useSiteImages,
  useSiteNews,
  useSiteNewsPost,
  useSiteResultTeams,
  useSiteSchedule,
  useSiteVisibility,
  useTeamSite,
  useUpdateSiteImageMutation as useUpdateSiteImage,
  useWidgetKeys,
  useWidgetUsage,
} from "../generated/hooks/website-revamp";

// --- news posts ------------------------------------------------------------------------------------

/** The list with one post put back in its place (or added first), so the panel shows it at once. */
function withPost(list: SiteNewsListWire | undefined, post: SiteNewsPostWire) {
  if (!list) return list;
  const rest = list.posts.filter((p) => p.id !== post.id);
  return { ...list, posts: [post, ...rest] };
}

/** The `onSuccess` of every post write: the answer goes into the list at once. */
function usePostInList() {
  const qc = useQueryClient();
  return (post: SiteNewsPostWire) =>
    qc.setQueryData<SiteNewsListWire | undefined>(newsKey(), (l) => withPost(l, post));
}

export const useCreateSiteNews = () => useCreateSiteNewsMutation({ onSuccess: usePostInList() });

export const useSaveSiteNews = () => useSaveSiteNewsMutation({ onSuccess: usePostInList() });

/** Publish now, or at `at` (the academy's chosen time as ISO; within a year). */
export const usePublishSiteNews = () => usePublishSiteNewsMutation({ onSuccess: usePostInList() });

export const useUnpublishSiteNews = () =>
  useUnpublishSiteNewsMutation({ onSuccess: usePostInList() });

/** Delete a post (a live one leaves the site at once). */
export function useDeleteSiteNews() {
  const qc = useQueryClient();
  return useDeleteSiteNewsMutation({
    onSuccess: (_r, id) =>
      qc.setQueryData<SiteNewsListWire | undefined>(newsKey(), (l) =>
        l ? { ...l, posts: l.posts.filter((p) => p.id !== id) } : l,
      ),
  });
}

// --- scheduled publishing --------------------------------------------------------------------------

/** The `onSuccess` of every schedule write: the answer is the whole view. */
function useScheduleView() {
  const qc = useQueryClient();
  return (view: unknown) => qc.setQueryData(scheduleKey(), view);
}

export const useSetSiteSchedule = () =>
  useSetSiteScheduleMutation({ onSuccess: useScheduleView() });
export const useIncludeInSiteSchedule = () =>
  useIncludeInSiteScheduleMutation({ onSuccess: useScheduleView() });
export const useCancelSiteSchedule = () =>
  useCancelSiteScheduleMutation({ onSuccess: useScheduleView() });
export const useRestoreSiteSchedule = () =>
  useRestoreSiteScheduleMutation({ onSuccess: useScheduleView() });

// --- booking form settings -------------------------------------------------------------------------

/** Save the whole settings (a PUT; the answer replaces the cached view). */
export function useSaveSiteFormSettings() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (settings: SiteFormSettings) => api.saveSiteFormSettings(settings),
    onSuccess: (view) => qc.setQueryData(formsKey(), view),
  });
}

// --- who sees the website (Website → Visibility) ------------------------------------------------------

/**
 * Change who sees the website (the answer replaces the cached view). `useSiteVisibility` (the mode,
 * whether a password is set, never the password, the end time and the contact) is generated.
 */
export function useSaveSiteVisibility() {
  const qc = useQueryClient();
  return useSaveSiteVisibilityMutation({
    onSuccess: (view) => qc.setQueryData(visibilityKey(), view),
  });
}

// --- publishable widget keys -----------------------------------------------------------------------

/** A key put back in the list (or added), so the screens show it at once. */
function withKey(list: WidgetKeysWire | undefined, key: WidgetKeyWire): WidgetKeysWire | undefined {
  if (!list) return list;
  const at = list.keys.findIndex((k) => k.id === key.id);
  const keys = at < 0 ? [...list.keys, key] : list.keys.map((k) => (k.id === key.id ? key : k));
  return { ...list, keys };
}

/** The `onSuccess` of the key writes that answer with one key: it goes into the list at once. */
function useKeyInList() {
  const qc = useQueryClient();
  return (key: WidgetKeyWire) =>
    qc.setQueryData<WidgetKeysWire | undefined>(widgetKeysKey(), (l) => withKey(l, key));
}

/** The `onSuccess` of the writes that answer with the whole list of keys. */
function useKeyList() {
  const qc = useQueryClient();
  return (list: WidgetKeysWire) => qc.setQueryData(widgetKeysKey(), list);
}

export const useCreateWidgetKey = () => useCreateWidgetKeyMutation({ onSuccess: useKeyInList() });
export const useChangeWidgetKeySites = () =>
  useChangeWidgetKeySitesMutation({ onSuccess: useKeyInList() });
export const useDismissWidgetHost = () =>
  useDismissWidgetHostMutation({ onSuccess: useKeyInList() });
export const useRotateWidgetKey = () => useRotateWidgetKeyMutation({ onSuccess: useKeyInList() });

/**
 * Revoke (also "Stop it now"). The caller keeps the same idempotency key for a retry after
 * "Confirm it's you" (`revokeAttemptKey`), so the revoke runs once however often it is sent.
 */
export const useRevokeWidgetKey = () => useRevokeWidgetKeyMutation({ onSuccess: useKeyList() });

/** A fresh idempotency key for one revoke (kept across its "Confirm it's you" retry). */
export const revokeAttemptKey: () => string = newIdempotencyKey;

/** "Check my site": our server opens the page and looks for the code. */
export function useCheckWidgetPage() {
  const api = useApi();
  return useMutation({ mutationFn: (url: string) => api.checkWidgetPage(url) });
}

// --- connecting a plugin or an app -----------------------------------------------------------------

/** What the approval page asks before Allow: a POST that reads, so it has no registry entry of its own. */
const connectPreview: EndpointSpec = {
  resource: "websiteRevamp",
  op: "get",
  key: ["marketing", "widget-connect"],
};

/**
 * What the approval page asks before Allow, from the request code in its address. Not cached: the
 * answer changes as the request is answered or runs out.
 */
export function useWidgetConnectPreview(code: string | null, enabled = true) {
  return useEndpointQuery(
    connectPreview,
    { code: code ?? "" },
    (api, p) => api.previewWidgetConnect(p.code),
    { enabled: enabled && !!code, retry: false, gcTime: 0, refetchOnWindowFocus: false },
  );
}

/** Disconnect on a connected card: the shop's address leaves its key (`id` is the key's id). */
export const useDisconnectWidgetConnection = () =>
  useDisconnectWidgetConnectionMutation({ onSuccess: useKeyList() });

// --- the site's pictures ---------------------------------------------------------------------------

/** A 5-minute link to one width of a picture, for the editor's thumbnail. */
const imageUrl: EndpointSpec = {
  resource: "websiteRevamp",
  op: "get",
  key: ["marketing", "site-image-url"],
};

/** A 5-minute link to one width of a picture, for the editor's thumbnail. */
export function useSiteImagePreviewUrl(key: string | null, width = 480) {
  return useEndpointQuery(
    imageUrl,
    { key: key ?? "", width },
    (api, p) => api.siteImagePreviewUrl(p.key, p.width),
    // The link lives 5 minutes; read a new one a little before.
    { enabled: !!key, retry: false, staleTime: 240_000, gcTime: 240_000 },
  );
}

// --- coaches' own answers --------------------------------------------------------------------------

/** The chosen coaches' own answers ("Shown", "Asked, waiting", "Said no"). */
export const useSiteCoachAnswers = (refs: readonly string[], enabled = true) =>
  useSiteCoachAnswersFor(refs, enabled && refs.length > 0);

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

/** Change a team's two switches; both reads refresh after. */
export function useSaveTeamSite() {
  const qc = useQueryClient();
  return useSaveTeamSiteMutation({
    onSuccess: (next: TeamSiteView) => {
      qc.setQueryData(teamKey(next.teamId), next);
      qc.setQueryData<{ teams: readonly TeamSiteView[] }>(teamsKey(), (old) =>
        old ? { teams: old.teams.map((t) => (t.teamId === next.teamId ? next : t)) } : old,
      );
    },
  });
}

// --- an organisation's website hub -----------------------------------------------------------------

/** Save (and publish or take down) the hub; the answer replaces the cached panel. */
export function useSaveOrgSiteHub() {
  const qc = useQueryClient();
  return useSaveOrgSiteHubMutation({
    onSuccess: (view, i) =>
      qc.setQueryData(endpointKeys.websiteRevamp.orgSiteHub(i.organizationId), view),
  });
}

/** The saved widgets list type, for screens that read the cached answer. */
export type SavedWidgetsView = SavedWidgetsWire;
