import {
  addDismissal,
  EMPTY_DISMISSALS,
  validateDismissals,
  type DismissalsValue,
} from "@academorix/domain";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useState } from "react";

import { isApiError } from "../core/errors";
import { newIdempotencyKey } from "../core/idempotency";
import { useApi } from "./api-context";
import { settingsFwKeys, useEffectiveSettings } from "./settings-fw";

/*
 * Per-user dismissals (row 15.36): the user-scope setting `ui.dismissals`, so a closed notice
 * stays closed on every browser and device. The dismissal hides at once (local state); the
 * write merges with the server's list and, on a stale `expectedVersion`, re-reads and retries
 * once. A failed write keeps it hidden for this visit only.
 */

const KEY = "ui.dismissals" as const;

const parse = (value: unknown): DismissalsValue =>
  validateDismissals(value) === null ? (value as DismissalsValue) : EMPTY_DISMISSALS;

export function useDismissals() {
  const api = useApi();
  const qc = useQueryClient();
  const user = useEffectiveSettings("user");
  const entry = user.data?.entries.find((e) => e.key === KEY);
  const [local, setLocal] = useState<readonly string[]>([]);
  const server = parse(entry?.value).ids;

  const isDismissed = useCallback(
    (id: string) => local.includes(id) || server.includes(id),
    [local, server],
  );

  const dismiss = useCallback(
    async (id: string) => {
      setLocal((l) => [...l, id]);
      const write = async (base: unknown, expectedVersion: number | undefined, retry: boolean) => {
        try {
          await api.putSetting({
            idempotencyKey: newIdempotencyKey(),
            scope: "user",
            key: KEY,
            value: addDismissal(parse(base), id),
            ...(expectedVersion !== undefined ? { expectedVersion } : {}),
          });
        } catch (e) {
          if (!retry || !(isApiError(e, "aborted") || isApiError(e, "failed_precondition")))
            throw e;
          const fresh = (await api.effectiveSettings("user")).entries.find((x) => x.key === KEY);
          await write(fresh?.value, fresh?.rowVersion, false);
        }
      };
      try {
        await write(entry?.value, entry?.rowVersion, true);
        void qc.invalidateQueries({ queryKey: settingsFwKeys.effective("user") });
      } catch {
        /* hidden for this visit only; the next dismissal tries again */
      }
    },
    [api, entry, qc, setLocal],
  );

  return {
    /** The server's answer has arrived (or failed): showing a notice before this would flash. */
    ready: !user.isPending,
    isDismissed,
    dismiss,
  };
}
