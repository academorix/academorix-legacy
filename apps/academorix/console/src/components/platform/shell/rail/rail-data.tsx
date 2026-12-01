import {
  useAdminInvoices,
  useAdminRegistrations,
  useEffectiveSettings,
  useMessageInbox,
  useSaveSetting,
} from "@academorix/api/react";
import { useCallback, useEffect, useMemo, useState } from "react";

import { notify } from "#components/platform/notify";

import { movePin, readPinned, togglePin, type RailCountValues } from "./rail-model";

/*
 * What the rail reads: the counts of the three pages that carry one, and the person's pinned pages.
 * Counts come from queries the console already runs (the registrations list, the overdue invoices,
 * the message inbox); each runs only while the person may open that page, so a role without the page
 * never asks the server for its count.
 */

type CountKey = keyof RailCountValues;

/** The page each count sits on, to ask `canOpen` before its query mounts. */
export const COUNT_PAGES: Readonly<Record<CountKey, string>> = {
  registrations: "/enrollment/registrations",
  invoices: "/finance/invoices",
  messages: "/communication/messages",
};

function RegistrationsFeed({ onValue }: { onValue: (n: number | undefined) => void }) {
  const q = useAdminRegistrations({ status: "open" });
  const n = q.data?.length;
  useEffect(() => onValue(n), [n, onValue]);
  return null;
}

function InvoicesFeed({ onValue }: { onValue: (n: number | undefined) => void }) {
  const q = useAdminInvoices("overdue");
  const n = q.data?.length;
  useEffect(() => onValue(n), [n, onValue]);
  return null;
}

function MessagesFeed({ onValue }: { onValue: (n: number | undefined) => void }) {
  const q = useMessageInbox({ folder: "all" });
  const n = q.data?.unread;
  useEffect(() => onValue(n), [n, onValue]);
  return null;
}

/** The counts, and the (render-nothing) feeds that fill them: mount `feeds` once beside the rail. */
export function useRailCounts(canOpen: (href: string) => boolean) {
  const [counts, setCounts] = useState<RailCountValues>({});
  const set = useCallback(
    (key: CountKey) => (n: number | undefined) =>
      setCounts((c) => (c[key] === n ? c : { ...c, [key]: n })),
    [],
  );
  const onRegistrations = useMemo(() => set("registrations"), [set]);
  const onInvoices = useMemo(() => set("invoices"), [set]);
  const onMessages = useMemo(() => set("messages"), [set]);
  const feeds = (
    <>
      {canOpen(COUNT_PAGES.registrations) ? <RegistrationsFeed onValue={onRegistrations} /> : null}
      {canOpen(COUNT_PAGES.invoices) ? <InvoicesFeed onValue={onInvoices} /> : null}
      {canOpen(COUNT_PAGES.messages) ? <MessagesFeed onValue={onMessages} /> : null}
    </>
  );
  return { counts, feeds };
}

const PINNED_KEY = "appearance.pinned" as const;

/**
 * The pinned pages: the user-scope setting `appearance.pinned` (`{ v: 1, ids }`, nav item ids), so pins
 * follow the person across browsers. A pin shows at once; a failed save puts the saved list back.
 */
export function usePinnedPages(failed: string) {
  const user = useEffectiveSettings("user");
  const save = useSaveSetting();
  const mutate = save.mutate;
  const saved = useMemo(
    () => readPinned(user.data?.entries.find((e) => e.key === PINNED_KEY)?.value),
    [user.data],
  );
  const [local, setLocal] = useState<string[] | null>(null);
  const ids = local ?? saved;
  const write = useCallback(
    (next: string[]) => {
      setLocal(next);
      mutate(
        { scope: "user", key: PINNED_KEY, value: { v: 1, ids: next } },
        {
          onError: () => notify.danger(failed),
          onSettled: () => setLocal(null),
        },
      );
    },
    [mutate, failed],
  );
  const toggle = useCallback((id: string) => write(togglePin(ids, id)), [ids, write]);
  /** Workspace's drag handle: the pin `id` takes the place of `overId`. */
  const reorder = useCallback(
    (id: string, overId: string) => {
      const next = movePin(ids, id, overId);
      if (next.some((x, i) => x !== ids[i])) write(next);
    },
    [ids, write],
  );
  return { ids, toggle, reorder };
}
