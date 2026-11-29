import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";

import type { AcademorixClient } from "../client";
import { withIdempotencyKey } from "../endpoint-registry";
import type {
  SaveSiteV2Input,
  SiteEditorV2View,
  SitePreviewToken,
  SitePreviewView,
  SitePublishV2View,
  SiteReferenceKind,
  SiteReferences,
  SiteRestoreView,
} from "../comms/marketing";
import { useApi } from "./api-context";
import { configKeys, useFlag } from "./config";
import { marketingKeys } from "./marketing";

/*
 * The Website editor (plan sites-builder-2026-11-12 §3, §10), behind `sites.builder`; the server
 * checks the flag on every call, so these hooks never decide it.
 *
 *   useSiteEditorV2()      the draft as v2 + what is live (`GET /marketing/site/v2`)
 *   useSaveSiteV2()        autosave (`PUT /marketing/site/v2`, optimistic version; `aborted` =
 *                          someone else saved: reload)
 *   usePublishSiteV2()     the site and a staged brand together; the answer reports each half
 *   useRevertSiteV2()      back to the classic site (live and as the draft)
 *   useUnpublishSite()     take the website offline
 *   useAttachSiteShareImage()  an uploaded share image's public address (either editor)
 *   useSiteVersions()      the kept published versions; useSiteVersion(id) one with its document
 *   useRestoreSiteVersion() a kept version becomes the draft (the save's version guard)
 *   useSiteReferences(k)   which records of a kind the published site names (the chips)
 *   useSiteReference(k, id) one record's line in them (label and pages)
 *   useSitePreview()       a short-lived preview token for the iframe: minted on mount, renewed
 *                          before it expires, ended on unmount (and at sign-out:
 *                          `endSitePreviewIfOpen`); a renewal sends the held token so the same
 *                          grant is extended; a failed end is handed to the caller's
 *                          `onEndFailed` (the console toasts it), never thrown
 *   useMintPreviewView()   a one-minute frame handle for the held token: the iframe's address is
 *                          `/~preview/<handle>/…`, so the token itself never appears in a URL
 *
 * Every write carries an idempotency key (`withIdempotencyKey`). The editor's key sits under
 * "marketing", so any marketing write refreshes it; a save writes its answer into the cache
 * instead of refetching, so the screen never jumps while someone types.
 */

export const websiteKeys = {
  editor: ["marketing", "site-v2"] as const,
  /** Under "marketing": a publish refreshes the list (a new version is kept). */
  versions: ["marketing", "site-v2-versions"] as const,
  version: (id: string) => ["marketing", "site-v2-version", id] as const,
  /** Under "marketing": a publish, revert or unpublish refreshes the chips. */
  references: (kind: SiteReferenceKind) => ["marketing", "site-references", kind] as const,
};

/** The tenancy snapshot (switchers, logo, brand colour) — refreshed when a brand goes live. */
const TENANT_ROOT = ["tenant"] as const;
/** Every theming read (the saved theme, a staged theme draft) — refreshed when a brand goes live. */
const THEMING_ROOT = ["theming"] as const;

type WithoutKey<T> = Omit<T, "idempotencyKey"> & { idempotencyKey?: string };

/** The draft and what is live. Not refetched on focus: the editor owns the draft while open. */
export const useSiteEditorV2 = (opts: { enabled?: boolean } = {}) => {
  const api = useApi();
  return useQuery({
    queryKey: websiteKeys.editor,
    queryFn: () => api.siteEditorV2(),
    enabled: opts.enabled ?? true,
    refetchOnWindowFocus: false,
  });
};

/** Autosave. The answer replaces the cached view (new version), nothing refetches. */
export const useSaveSiteV2 = () => {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: WithoutKey<SaveSiteV2Input>) => api.saveSiteV2(withIdempotencyKey(input)),
    onSuccess: (view: SiteEditorV2View) => {
      qc.setQueryData(websiteKeys.editor, view);
      // The old editor's GET answers read-only once a v2 draft exists (F4).
      void qc.invalidateQueries({ queryKey: marketingKeys.site, exact: true });
    },
  });
};

/**
 * Publish the saved draft (and a brand staged in the editor). Resolves with each half's outcome
 * (`result.site`, `result.brand`); a refusal before anything changed rejects as usual.
 */
export const usePublishSiteV2 = () => {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: WithoutKey<{ version: number; idempotencyKey: string }>) =>
      api.publishSiteV2(withIdempotencyKey(input)),
    onSuccess: (view: SitePublishV2View) => {
      qc.setQueryData(websiteKeys.editor, view);
      if (view.result.brand === "ok") brandChanged(qc);
    },
    onSettled: () => qc.invalidateQueries({ queryKey: marketingKeys.all }),
  });
};

/** A brand that went live with a Publish: the same refresh as saving it on the Branding page. */
function brandChanged(qc: ReturnType<typeof useQueryClient>) {
  void qc.invalidateQueries({ queryKey: THEMING_ROOT });
  void qc.invalidateQueries({ queryKey: TENANT_ROOT });
  void qc.invalidateQueries({ queryKey: configKeys.member });
}

/** Back to the classic site: the classic copy goes live and becomes the draft again. */
export const useRevertSiteV2 = () => {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { idempotencyKey?: string } = {}) =>
      api.revertSiteV2(withIdempotencyKey(input)),
    onSuccess: (view: SiteEditorV2View) => qc.setQueryData(websiteKeys.editor, view),
    onSettled: () => qc.invalidateQueries({ queryKey: marketingKeys.all }),
  });
};

/**
 * The share image (ACA-712): attach an uploaded `site_share_image` file to the academy and get
 * its public address back for `seo.ogImage`. Changes nothing for visitors until the site is
 * published, so it refreshes no query.
 */
export const useAttachSiteShareImage = () => {
  const api = useApi();
  return useMutation({
    mutationFn: (input: { fileId: string; idempotencyKey?: string }) =>
      api.attachSiteShareImage(withIdempotencyKey(input)),
  });
};

/** The kept published versions, newest first (canvas EditorHistory). */
export const useSiteVersions = (opts: { enabled?: boolean } = {}) => {
  const api = useApi();
  return useQuery({
    queryKey: websiteKeys.versions,
    queryFn: () => api.siteVersions(),
    enabled: opts.enabled ?? true,
  });
};

/** One kept version with its document (to compare with what is live). */
export const useSiteVersion = (id: string | null) => {
  const api = useApi();
  return useQuery({
    queryKey: websiteKeys.version(id ?? ""),
    queryFn: () => api.siteVersion(id!),
    enabled: !!id,
  });
};

/**
 * A kept version becomes the draft, through the same save and version guard as the autosave
 * (`aborted` = the draft changed since: reload). The answer replaces the cached editor view.
 */
export const useRestoreSiteVersion = () => {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: WithoutKey<{ id: string; version: number; idempotencyKey: string }>) =>
      api.restoreSiteVersion(withIdempotencyKey(input)),
    onSuccess: (view: SiteRestoreView) => qc.setQueryData(websiteKeys.editor, view),
  });
};

/** Take the website offline now (visitors get "not found"); the draft stays. */
export const useUnpublishSite = () => {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { idempotencyKey?: string } = {}) =>
      api.unpublishSite(withIdempotencyKey(input)),
    onSettled: () => qc.invalidateQueries({ queryKey: marketingKeys.all }),
  });
};

/**
 * The records of a kind the published website names ("Shown on the website" chips on the team,
 * plan, trial and branch screens), as a set of public ids the caller may read. Asks nothing while
 * `sites.builder` is off (the server would answer an empty list anyway).
 */
export const useSiteReferences = (kind: SiteReferenceKind) => {
  const api = useApi();
  const on = useFlag("sites.builder");
  return useQuery({
    queryKey: websiteKeys.references(kind),
    queryFn: () => api.siteReferences(kind),
    // A Set is derived per render, never cached: the query cache may be persisted as JSON.
    select: (r: { ids: string[] }) => new Set(r.ids),
    enabled: on,
    staleTime: 60_000,
  });
};

/**
 * One record's line in the published website's references (the "Shown on the website" chip): the
 * public label and the pages that name it, or null when the site does not name it. It shares
 * `useSiteReferences`' cache entry (same key); only the selection differs.
 */
export const useSiteReference = (kind: SiteReferenceKind, id: string) => {
  const api = useApi();
  const on = useFlag("sites.builder");
  return useQuery({
    queryKey: websiteKeys.references(kind),
    queryFn: () => api.siteReferences(kind),
    select: (r: SiteReferences): SiteReferences["refs"][number] | null =>
      r.refs?.find((x) => x.id === id) ??
      (r.ids.includes(id) ? { id, label: null, pages: [] } : null),
    enabled: on,
    staleTime: 60_000,
  });
};

// --- preview token ---------------------------------------------------------------------------

/** Renew this long before the token runs out (the server keeps it 10 minutes). */
const RENEW_BEFORE_MS = 90_000;
/** Never renew more often than this, whatever the clock says. */
const MIN_RENEW_MS = 30_000;

/**
 * Told once when ending the preview fails (`DELETE /sites/preview` refused or unreachable). The
 * console shows it as a danger toast (`notify.apiError`, rule 4); this package has no toasts.
 */
export type SitePreviewEndFailed = (error: unknown) => void;

/**
 * Whether this tab holds a preview token (so sign-out knows to end it), and the one way to end
 * it: `opened()` after a mint, `endIfOpen` sends the DELETE at most once per opening (after
 * `onEnding`, which forgets the tab's shared token). Exported
 * as a factory so its rules are tested without a renderer; the tab uses one instance.
 */
export function createSitePreviewTracker(onEnding?: () => void) {
  let open = false;
  return {
    opened: () => {
      open = true;
    },
    /**
     * Never rejects and never waits on the report: sign-out and navigation go on either way (the
     * token expires on its own within 10 minutes). A failure reaches `onFailed` exactly once.
     */
    endIfOpen: async (api: AcademorixClient, onFailed?: SitePreviewEndFailed): Promise<void> => {
      if (!open) return;
      open = false;
      // Forget the tab's shared token first: the next mount mints a new one.
      onEnding?.();
      try {
        await api.endSitePreview();
      } catch (error) {
        try {
          onFailed?.(error);
        } catch {
          // A report that throws must not turn into a failed sign-out.
        }
      }
    },
  };
}

const tabPreview = createSitePreviewTracker(() => resetSharedPreview());
/**
 * Editors mounted in this tab. An editor that remounts (a reload after a conflict) keeps the
 * token: ending it on the way out would race the new mount's renewal and could end the new one.
 */
let holders = 0;

/**
 * The tab's one preview token, and the one mint in flight. The server keeps a single token per
 * member and ends the older one when a new one is minted without the current token, so two
 * overlapping mints (two mounts, a renewal during a frame's refresh) would leave one of them with
 * a token that no longer works. Every mount shares this one, and a mint that is already running is
 * joined, never started twice. Memory only: never a URL, storage or log.
 */
const shared: {
  api: AcademorixClient | null;
  token: string | null;
  inflight: Promise<SitePreviewToken> | null;
} = { api: null, token: null, inflight: null };

/** Mint (or renew) the tab's token, joining a mint already in flight (exported for tests). */
export function mintSharedPreview(api: AcademorixClient): Promise<SitePreviewToken> {
  if (shared.api !== api) {
    // Another client (another academy or session): its own token, never this one's.
    shared.api = api;
    shared.token = null;
    shared.inflight = null;
  }
  if (!shared.inflight) {
    const run = api
      .mintSitePreview(shared.token ?? undefined)
      .then((t) => {
        shared.token = t.token;
        return t;
      })
      .finally(() => {
        if (shared.inflight === run) shared.inflight = null;
      });
    shared.inflight = run;
  }
  return shared.inflight;
}

/** Forget the tab's token and any mint in flight (sign-out, tests). */
export function resetSharedPreview(): void {
  shared.api = null;
  shared.token = null;
  shared.inflight = null;
}

/**
 * End the preview token if an editor opened one. Called by sign-out while the session still
 * works; a failure is handed to `onFailed` (the console toasts it) and never rejects.
 */
export function endSitePreviewIfOpen(
  api: AcademorixClient,
  onFailed?: SitePreviewEndFailed,
): Promise<void> {
  return tabPreview.endIfOpen(api, onFailed);
}

export interface SitePreviewOptions {
  /** Ending the token when the last editor closes failed (the console toasts it). */
  onEndFailed?: SitePreviewEndFailed;
}

export interface SitePreviewState {
  token: string | null;
  expiresAt: string | null;
  /** The last mint failed (flag off, no permission, a console origin the server refused). */
  error: unknown;
  /** Mint again now: a publish ends the token (the server's rule), so the editor asks after one. */
  renew: () => void;
}

/** When to renew a token expiring at `expiresAt` (ms from `now`; pure, exported for tests). */
export function previewRenewIn(expiresAt: string, now: number): number {
  const at = Date.parse(expiresAt);
  if (!Number.isFinite(at)) return MIN_RENEW_MS;
  return Math.max(MIN_RENEW_MS, at - now - RENEW_BEFORE_MS);
}

/**
 * The editor's preview token while `enabled`: minted at once, renewed before it runs out and
 * when the tab comes back after it ran out, ended when the editor closes. The token is bound
 * server-side to this academy, this person and this console origin; it is never stored.
 */
export function useSitePreview(
  enabled: boolean,
  options: SitePreviewOptions = {},
): SitePreviewState {
  const api = useApi();
  // The latest report, read when the editor closes (not a reason to mint again).
  const onEndFailed = useRef(options.onEndFailed);
  useEffect(() => {
    onEndFailed.current = options.onEndFailed;
  }, [options.onEndFailed]);
  const [state, setState] = useState<Omit<SitePreviewState, "renew">>({
    token: null,
    expiresAt: null,
    error: null,
  });
  const expires = useRef<string | null>(null);
  const mintNow = useRef<() => void>(() => undefined);

  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const mint = async () => {
      try {
        // Renewing: the tab's token travels in a header (never a URL) so the grant is extended;
        // a mint already running (another mount) is joined, so the two never end each other.
        const t: SitePreviewToken = await mintSharedPreview(api);
        if (!alive) return;
        tabPreview.opened();
        expires.current = t.expiresAt;
        setState({ token: t.token, expiresAt: t.expiresAt, error: null });
        clearTimeout(timer);
        timer = setTimeout(() => void mint(), previewRenewIn(t.expiresAt, Date.now()));
      } catch (error) {
        if (alive) setState({ token: null, expiresAt: null, error });
      }
    };
    // A sleeping laptop skips timers: when the tab is back and the token ran out, mint again.
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      const at = expires.current ? Date.parse(expires.current) : 0;
      if (at - Date.now() < RENEW_BEFORE_MS) void mint();
    };
    holders++;
    mintNow.current = () => void mint();
    void mint();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      alive = false;
      clearTimeout(timer);
      mintNow.current = () => undefined;
      document.removeEventListener("visibilitychange", onVisible);
      holders--;
      // After this commit: a remount has registered by then and keeps the token.
      setTimeout(() => {
        if (holders === 0) void endSitePreviewIfOpen(api, onEndFailed.current);
      }, 0);
    };
  }, [api, enabled]);

  const renew = useCallback(() => mintNow.current(), []);
  return { ...state, renew };
}

/**
 * Mint a fresh one-minute frame handle for the preview token (`POST /marketing/site/v2/preview/view`).
 * Call it every time the frame (re)loads; the handle, not the token, goes in the address. A failure
 * rejects, so the caller can show its error state.
 */
export function useMintPreviewView(): (token: string) => Promise<SitePreviewView> {
  const api = useApi();
  return useCallback((token: string) => api.mintSitePreviewView(token), [api]);
}
