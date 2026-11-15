import { newIdempotencyKey } from "@academorix/api";
import { useApi } from "@academorix/api/react";
import type {
  WidgetCheckWire,
  WidgetKeyKind,
  WidgetKeysWire,
  WidgetKeyWire,
  WidgetUsageWire,
} from "@academorix/domain";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

/*
 * Publishable widget keys, allowed sites, Check my site and usage (canvas EmbedKeys, EmbedSnippet,
 * EmbedUsage), over the marketing endpoints (`services/comms/marketing/site-widget-keys.ts`):
 *
 *   listWidgetKeys          GET    /marketing/site/widget-keys
 *   createWidgetKey         POST   /marketing/site/widget-keys
 *   changeWidgetKeySites    PATCH  /marketing/site/widget-keys/:id/sites      (add | remove)
 *   rotateWidgetKey         POST   /marketing/site/widget-keys/:id/rotate     (grace)
 *   revokeWidgetKey         POST   /marketing/site/widget-keys/:id/revoke     (fresh second factor)
 *   dismissWidgetHost       POST   /marketing/site/widget-keys/:id/dismiss    ("Not ours")
 *   checkWidgetPage         POST   /marketing/site/widget-check
 *   widgetUsage             GET    /marketing/site/widget-usage?days=
 *
 * The calls go through the console's API client by name (as the Website editor's news and
 * Assistant files do); until the route table in `@academorix/api` maps them (lead: this lane's
 * report, "API wiring"), the client answers "not available" and the screens show that state.
 * Every write carries an idempotency key and refreshes the keys (and usage). This file moves into
 * `@academorix/api/react` with the generated hooks.
 */

interface WidgetKeysApi {
  listWidgetKeys(): Promise<WidgetKeysWire>;
  createWidgetKey(i: {
    idempotencyKey: string;
    name: string;
    kind: WidgetKeyKind;
    sites?: string[];
  }): Promise<WidgetKeyWire>;
  changeWidgetKeySites(i: {
    idempotencyKey: string;
    id: string;
    add?: string;
    remove?: string;
  }): Promise<WidgetKeyWire>;
  rotateWidgetKey(i: {
    idempotencyKey: string;
    id: string;
    grace: boolean;
  }): Promise<WidgetKeyWire>;
  revokeWidgetKey(i: {
    idempotencyKey: string;
    id: string;
    reason?: string;
  }): Promise<WidgetKeysWire>;
  dismissWidgetHost(i: {
    idempotencyKey: string;
    id: string;
    host: string;
  }): Promise<WidgetKeyWire>;
  checkWidgetPage(i: { url: string }): Promise<WidgetCheckWire>;
  widgetUsage(i: { days: string }): Promise<WidgetUsageWire>;
}

/** The client, read through the names the route table maps (see the note above). */
const useKeysApi = (): WidgetKeysApi => useApi() as unknown as WidgetKeysApi;

/** One idempotency key per write (the server runs a retried write once). */
const idem = () => newIdempotencyKey();

const KEYS = ["marketing", "widget-keys"] as const;
const USAGE = ["marketing", "widget-usage"] as const;

export const widgetKeyQueries = {
  keys: KEYS,
  usage: (days: 7 | 30) => [...USAGE, days] as const,
};

/** The academy's keys (working and old), the limits and whether this person may manage them. */
export function useWidgetKeys(enabled = true) {
  const api = useKeysApi();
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
  const api = useKeysApi();
  return useQuery({
    queryKey: widgetKeyQueries.usage(days),
    queryFn: () => api.widgetUsage({ days: String(days) }),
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

function useKeyWrite<I>(call: (api: WidgetKeysApi, input: I) => Promise<WidgetKeyWire>) {
  const api = useKeysApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: I) => call(api, input),
    onSuccess: (key) =>
      qc.setQueryData<WidgetKeysWire | undefined>(widgetKeyQueries.keys, (l) => withKey(l, key)),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: widgetKeyQueries.keys });
      void qc.invalidateQueries({ queryKey: USAGE });
    },
  });
}

export const useCreateWidgetKey = () =>
  useKeyWrite<{ name: string; kind: WidgetKeyKind; sites?: string[] }>((api, i) =>
    api.createWidgetKey({ ...i, idempotencyKey: idem() }),
  );

export const useChangeWidgetKeySites = () =>
  useKeyWrite<{ id: string; add?: string; remove?: string }>((api, i) =>
    api.changeWidgetKeySites({ ...i, idempotencyKey: idem() }),
  );

export const useDismissWidgetHost = () =>
  useKeyWrite<{ id: string; host: string }>((api, i) =>
    api.dismissWidgetHost({ ...i, idempotencyKey: idem() }),
  );

export const useRotateWidgetKey = () =>
  useKeyWrite<{ id: string; grace: boolean }>((api, i) =>
    api.rotateWidgetKey({ ...i, idempotencyKey: idem() }),
  );

/**
 * Revoke (also "Stop it now"). The same idempotency key is kept for a retry after "Confirm it's
 * you", so the revoke runs once however often it is sent.
 */
export function useRevokeWidgetKey() {
  const api = useKeysApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (i: { id: string; reason?: string; idempotencyKey: string }) =>
      api.revokeWidgetKey(i),
    onSuccess: (list) => qc.setQueryData(widgetKeyQueries.keys, list),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: widgetKeyQueries.keys });
      void qc.invalidateQueries({ queryKey: USAGE });
    },
  });
}

/** A fresh idempotency key for one revoke (kept across its "Confirm it's you" retry). */
export const revokeAttemptKey = idem;

/** "Check my site": our server opens the page and looks for the code. */
export function useCheckWidgetPage() {
  const api = useKeysApi();
  return useMutation({ mutationFn: (url: string) => api.checkWidgetPage({ url }) });
}
