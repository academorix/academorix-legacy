import { Xmark } from "@gravity-ui/icons";
import { Button, Chip } from "@heroui/react";
import { useCallback, useEffect, useMemo } from "react";
import { useSearchParams } from "react-router";

import { useI18n } from "@/components/i18n/i18n";
import { WORKSPACE_HINT } from "@/functions/workspace-hint.function";

import { notify } from "../notify";

/**
 * `?<param>=<public id>` on a list page whose rows have no drawer (spec 054 B8: refunds
 * `?refund=`, approvals `?id=`, from the phone's "Open in console"). The list narrows to that
 * one row, with its own actions, and a chip shows everything again. A record the loaded list
 * doesn't hold (outside access, decided, removed) is reported like `useOpenRecord` and dropped.
 */
export function useLinkedRecord<T, L extends { data: readonly T[] | undefined }>(
  list: L,
  param: string,
  idOf: (row: T) => string,
) {
  const { t } = useI18n();
  const [params, setParams] = useSearchParams();
  const id = params.get(param);
  const clear = useCallback(
    () =>
      setParams(
        (p) => {
          const n = new URLSearchParams(p);
          n.delete(param);
          return n;
        },
        { replace: true },
      ),
    [param, setParams],
  );
  const narrowed = useMemo(() => {
    if (id === null || !list.data) return list;
    return { ...list, data: list.data.filter((r) => idOf(r) === id) };
  }, [list, id, idOf]);
  // Not judged while a `?workspace=` switch is still on offer (see `useOpenRecord`).
  const missing = id !== null && narrowed.data?.length === 0 && !params.has(WORKSPACE_HINT);
  useEffect(() => {
    if (!missing) return;
    notify.warning(t("console.records.notFoundTitle"), {
      description: t("console.records.notInList"),
    });
    clear();
  }, [missing, clear, t]);

  const chip =
    id !== null && !missing ? (
      <div className="flex flex-wrap items-center gap-2">
        <Chip size="md" variant="soft">
          <Chip.Label>{t("console.records.linkedOnly")}</Chip.Label>
        </Chip>
        <Button size="sm" variant="ghost" onPress={clear}>
          <Xmark aria-hidden className="size-4" />
          {t("console.records.showAll")}
        </Button>
      </div>
    ) : null;
  return [narrowed, chip, id !== null] as const;
}
