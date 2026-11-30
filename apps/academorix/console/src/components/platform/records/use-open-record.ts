import { useEffect, useState } from "react";
import { useSearchParams } from "react-router";

import { useI18n } from "@/components/i18n/i18n";
import { WORKSPACE_HINT } from "@/functions/workspace-hint.function";

import { notify } from "../notify";

/**
 * `?open=<public id>` on a list page (record links, ⌘K, QR codes): the row to open in its drawer.
 * When the list has loaded without that record — outside the caller's access, archived, removed
 * or not in this list — the person is told so instead of landing on a page that opens nothing.
 * `alias` is a second param read the same way (`?invoice=` from the phone, spec 054 B8).
 */
export function useOpenRecord<T>(
  rows: readonly T[] | null | undefined,
  idOf: (row: T) => string,
  alias?: string,
) {
  const { t } = useI18n();
  const [params] = useSearchParams();
  const [openId, setOpenId] = useState<string | null>(
    () => params.get("open") ?? (alias ? params.get(alias) : null),
  );
  const selected = (openId !== null && rows?.find((r) => idOf(r) === openId)) || null;
  // Not judged while a `?workspace=` switch is still on offer: the record may be in that academy.
  const missing =
    openId !== null && rows != null && selected === null && !params.has(WORKSPACE_HINT);
  useEffect(() => {
    if (!missing) return;
    notify.warning(t("console.records.notFoundTitle"), {
      description: t("console.records.notInList"),
    });
    // oxlint-disable-next-line react/set-state-in-effect -- closes with the toast, a side effect render must not do (and must not repeat)
    setOpenId(null);
  }, [missing, t]);
  return [openId, setOpenId, selected] as const;
}
