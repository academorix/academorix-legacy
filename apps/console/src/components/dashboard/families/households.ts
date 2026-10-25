import type { AdminHouseholdQuery, AdminHouseholdRow } from "@academorix/api";
import { queryKeys, useAdminHouseholds, useApi } from "@academorix/api/react";
import type { CommunicationChannel, CommunicationPrefs } from "@academorix/domain";
import type { Translate } from "@academorix/i18n";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";

/*
 * Households come from the people service's households read (`adminHouseholds`): grouping,
 * balances, contact preference and consents are computed server-side, with the athlete
 * list's visibility. The id is the lowest guardian user id (the athlete id for a household of
 * one) — stable across reloads and shareable in a URL (/people/guardians/:householdId).
 */

export type Household = AdminHouseholdRow;

/** Catalog keys — translate with `t()`. */
export const CHANNEL_LABEL: Record<CommunicationChannel, AcademorixMessageKey> = {
  push: "console.athletes.families.channel.push",
  email: "console.athletes.families.channel.email",
  sms: "console.athletes.families.channel.sms",
  whatsapp: "console.athletes.families.channel.whatsapp",
};

/** "Email · English" — the first channel and the language. */
export function contactLabel(
  t: Translate<AcademorixMessageKey>,
  prefs: CommunicationPrefs | null,
): string | null {
  if (!prefs) return null;
  const ch = prefs.channels[0];
  return `${ch ? t(CHANNEL_LABEL[ch]) : "—"} · ${t(
    prefs.language === "ar"
      ? "console.athletes.language.ar"
      : prefs.language === "ru"
        ? "console.athletes.language.ru"
        : "console.athletes.language.en",
  )}`;
}

const PAGE = 100;

/**
 * Every household matching `query`: the first page through `useAdminHouseholds` (limit 100 —
 * usually the only request) and, when there is more, the remaining pages walked by cursor in
 * one follow-up query. Both keys sit under "admin", so athlete and guardian writes invalidate
 * them.
 */
export function useAllHouseholds(query: Omit<AdminHouseholdQuery, "cursor" | "limit"> = {}) {
  const api = useApi();
  const q: AdminHouseholdQuery = { ...query, limit: PAGE };
  const first = useAdminHouseholds(q);
  const cursor = first.data?.nextCursor ?? null;
  const rest = useQuery({
    queryKey: [...queryKeys.adminHouseholds(q), "rest", cursor] as const,
    enabled: cursor !== null,
    queryFn: async () => {
      const items: AdminHouseholdRow[] = [];
      let next: string | null = cursor;
      while (next) {
        const page = await api.adminHouseholds({ ...q, cursor: next });
        items.push(...page.items);
        next = page.nextCursor;
      }
      return items;
    },
  });
  const complete = first.data && (cursor === null || rest.data);
  const data = useMemo(
    () => (complete ? [...first.data!.items, ...(rest.data ?? [])] : undefined),
    [complete, first.data, rest.data],
  );
  return {
    data,
    isPending: !data && !first.isError && !rest.isError,
    isError: first.isError || rest.isError,
    error: first.error ?? rest.error,
    refetch: () => {
      void first.refetch();
      if (cursor !== null) void rest.refetch();
    },
  };
}
