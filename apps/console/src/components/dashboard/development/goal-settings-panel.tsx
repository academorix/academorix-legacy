import { useGoalSettings, useSaveGoalSettings } from "@academorix/api/react";
import { notify } from "@/components/platform";
import { GOAL_LIMIT_MAX, GOAL_LIMIT_MIN } from "@academorix/domain";
import { Lock } from "@gravity-ui/icons";
import { Skeleton } from "@heroui/react";
import { useMemo } from "react";

import { useT } from "@/lib/i18n";

import { EnumCombobox } from "../pickers";
import { describeError } from "../refine/http-error";
import { ErrorNote, Panel } from "../ui";

/*
 * Settings → Sports → Goals: the academy's active-goal limit per athlete (1–10, 3 by
 * default). Proposals beyond it are allowed; approving waits for a free slot. Owners and
 * admins change it (`goals.settings` → `canManage`); everyone else sees it read-only.
 */
export function GoalSettingsPanel() {
  const t = useT();
  const q = useGoalSettings();
  const save = useSaveGoalSettings();
  const canManage = q.data?.canManage ?? false;
  const limit = q.data?.goalLimit ?? null;
  const options = useMemo(
    () =>
      Array.from({ length: GOAL_LIMIT_MAX - GOAL_LIMIT_MIN + 1 }, (_, i) => {
        const n = GOAL_LIMIT_MIN + i;
        return { id: String(n), label: t("console.goals.settings.option", { count: n }) };
      }),
    [t],
  );

  return (
    <Panel
      action={
        q.data && !canManage ? (
          <p className="type-small inline-flex items-center gap-1.5 text-muted">
            <Lock aria-hidden className="size-3.5" />
            {t("console.goals.settings.viewOnly")}
          </p>
        ) : null
      }
      description={t("console.goals.settings.description")}
      title={t("console.goals.settings.title")}
    >
      {q.isError ? (
        <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
      ) : limit === null ? (
        <Skeleton className="h-16 w-full rounded-sm" />
      ) : (
        <div className="flex flex-wrap items-start gap-x-8 gap-y-4">
          <p className="type-small max-w-md text-muted">{t("console.goals.settings.body")}</p>
          <EnumCombobox
            className="w-56"
            data-testid="goal-limit"
            description={t("console.goals.settings.hint")}
            isDisabled={!canManage || save.isPending}
            label={t("console.goals.settings.limit")}
            options={options}
            value={String(limit)}
            onChange={(id) => {
              const n = id ? Number(id) : NaN;
              if (!Number.isInteger(n) || n === limit) return;
              save.mutate(
                { goalLimit: n },
                {
                  onSuccess: () => notify.success(t("console.goals.settings.saved", { count: n })),
                  onError: (e) => notify.danger(describeError(e)),
                },
              );
            }}
          />
        </div>
      )}
    </Panel>
  );
}
