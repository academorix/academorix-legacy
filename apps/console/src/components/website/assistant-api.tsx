import { newIdempotencyKey } from "@academorix/api";
import { useApi } from "@academorix/api/react";
import type {
  SiteAssistantDraftListWire,
  SiteAssistantDraftWire,
  SiteLocale,
  SiteScheduleViewWire,
} from "@academorix/domain";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";

/*
 * The Website editor's Assistant drafts and scheduled publishing, over the marketing endpoints
 * (`services/comms/marketing/site-assistant.ts`, `site-schedule.ts`). The calls go through the
 * console's API client by name; until the route table in `@academorix/api` maps them (lead: see
 * the w3-assistant report, "API wiring"), the client answers "not available" and the screens show
 * that state. Every write carries an idempotency key. Keys sit under "marketing" so a publish
 * refreshes them.
 */

interface ExtrasApi {
  siteAssistantDrafts(): Promise<SiteAssistantDraftListWire>;
  draftSiteSection(i: {
    idempotencyKey: string;
    pageId: string;
    sectionId: string;
    locale: SiteLocale;
    ask: string;
  }): Promise<SiteAssistantDraftWire>;
  draftSiteTranslation(i: {
    idempotencyKey: string;
    pageId: string;
    locale: SiteLocale;
  }): Promise<SiteAssistantDraftWire>;
  placeSiteDraft(i: { idempotencyKey: string; id: string }): Promise<SiteAssistantDraftWire>;
  approveSiteDraft(i: {
    idempotencyKey: string;
    id: string;
    readerLocale: string;
  }): Promise<SiteAssistantDraftWire>;
  discardSiteDraft(i: { idempotencyKey: string; id: string }): Promise<SiteAssistantDraftWire>;
  siteSchedule(): Promise<SiteScheduleViewWire>;
  setSiteSchedule(i: {
    idempotencyKey: string;
    runAt: string;
    version: number;
  }): Promise<SiteScheduleViewWire>;
  includeInSiteSchedule(i: {
    idempotencyKey: string;
    version: number;
  }): Promise<SiteScheduleViewWire>;
  cancelSiteSchedule(i: { idempotencyKey: string }): Promise<SiteScheduleViewWire>;
  restoreSiteSchedule(i: { idempotencyKey: string; id: string }): Promise<SiteScheduleViewWire>;
}

/** The client, read through the names the route table maps (see the note above). */
const useExtrasApi = (): ExtrasApi => useApi() as unknown as ExtrasApi;

export const extrasKeys = {
  drafts: ["marketing", "site-assistant-drafts"] as const,
  schedule: ["marketing", "site-schedule"] as const,
};

/** Open and placed Assistant drafts. */
export function useSiteAssistantDrafts(enabled = true) {
  const api = useExtrasApi();
  return useQuery({
    queryKey: extrasKeys.drafts,
    queryFn: () => api.siteAssistantDrafts(),
    enabled,
    refetchOnWindowFocus: false,
    retry: false,
  });
}

function useDraftWrite<I>(
  call: (api: ExtrasApi, input: I & { idempotencyKey: string }) => Promise<SiteAssistantDraftWire>,
) {
  const api = useExtrasApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: I) => call(api, { ...input, idempotencyKey: newIdempotencyKey() }),
    onSettled: () => qc.invalidateQueries({ queryKey: extrasKeys.drafts }),
  });
}

export const useDraftSiteSection = () =>
  useDraftWrite<{ pageId: string; sectionId: string; locale: SiteLocale; ask: string }>((api, i) =>
    api.draftSiteSection(i),
  );

export const useDraftSiteTranslation = () =>
  useDraftWrite<{ pageId: string; locale: SiteLocale }>((api, i) => api.draftSiteTranslation(i));

export const usePlaceSiteDraft = () =>
  useDraftWrite<{ id: string }>((api, i) => api.placeSiteDraft(i));

export const useApproveSiteDraft = () =>
  useDraftWrite<{ id: string; readerLocale: string }>((api, i) => api.approveSiteDraft(i));

export const useDiscardSiteDraft = () =>
  useDraftWrite<{ id: string }>((api, i) => api.discardSiteDraft(i));

/** The waiting (or last) scheduled publish, the drift and the recent history. */
export function useSiteSchedule(enabled = true) {
  const api = useExtrasApi();
  return useQuery({
    queryKey: extrasKeys.schedule,
    queryFn: () => api.siteSchedule(),
    enabled,
    // The drift follows the draft: read again every half minute while the editor is open.
    refetchInterval: 30_000,
    retry: false,
  });
}

function useScheduleWrite<I>(
  call: (api: ExtrasApi, input: I & { idempotencyKey: string }) => Promise<SiteScheduleViewWire>,
) {
  const api = useExtrasApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: I) => call(api, { ...input, idempotencyKey: newIdempotencyKey() }),
    onSuccess: (view) => qc.setQueryData(extrasKeys.schedule, view),
  });
}

export const useSetSiteSchedule = () =>
  useScheduleWrite<{ runAt: string; version: number }>((api, i) => api.setSiteSchedule(i));
export const useIncludeInSiteSchedule = () =>
  useScheduleWrite<{ version: number }>((api, i) => api.includeInSiteSchedule(i));
export const useCancelSiteSchedule = () =>
  useScheduleWrite<Record<string, never>>((api, i) => api.cancelSiteSchedule(i));
export const useRestoreSiteSchedule = () =>
  useScheduleWrite<{ id: string }>((api, i) => api.restoreSiteSchedule(i));

// --- the editor's shared Assistant state ----------------------------------------------------------
//
// The docked panel, its toggle (top bar), the section rows' "AI draft" marker and the notices sit
// in different parts of the editor; this small store is what they share. Ids and flags only.

export interface AssistantDockState {
  /** The docked panel is open (no scrim: it sits beside the preview, ui.md "Overlays"). */
  open: boolean;
  /** The panel shows a translation draft into this language, or the chat when null. */
  translation: SiteLocale | null;
  /** The section the next ask is about ("@" in the ask field), or null for the selected one. */
  target: string | null;
  /** Sections still showing an unapproved AI draft (publish leaves them off the website). */
  aiSections: ReadonlySet<string>;
}

let dock: AssistantDockState = {
  open: false,
  translation: null,
  target: null,
  aiSections: new Set(),
};
const listeners = new Set<() => void>();

export function setAssistantDock(next: Partial<AssistantDockState>): void {
  dock = { ...dock, ...next };
  for (const f of listeners) f();
}

const subscribe = (f: () => void) => {
  listeners.add(f);
  return () => listeners.delete(f);
};

export function useAssistantDock(): AssistantDockState {
  return useSyncExternalStore(
    subscribe,
    () => dock,
    () => dock,
  );
}
