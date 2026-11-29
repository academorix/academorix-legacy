import type { AdminSportRow } from "@academorix/api";
import { Check, Lock } from "@gravity-ui/icons";
import { Button, Switch } from "@heroui/react";
import { useId } from "react";
import { useUpdate, type HttpError } from "@refinedev/core";

import { useT } from "@/components/i18n/i18n";

import { SportTag } from "./programme";
import { EnabledChip } from "./structure-kit";

/** One sport in the master list: pick it, and (managers) switch it on or off inline. */
export function SportListItem({
  row,
  canManage,
  selected,
  onPick,
}: {
  row: AdminSportRow;
  canManage: boolean;
  selected: boolean;
  onPick: () => void;
}) {
  const t = useT();
  const toggle = useUpdate<AdminSportRow, HttpError>();
  const blocked = row.enabled && row.disableBlockedReason !== null;
  const reasonId = useId();
  return (
    <div
      className={`rounded-surface border p-2 ${selected ? "border-accent bg-accent-soft" : "border-separator bg-surface"}`}
    >
      <div className="flex items-center gap-2">
        <Button
          aria-current={selected ? "true" : undefined}
          aria-label={row.name}
          className="h-auto min-h-11 min-w-0 flex-1 justify-start gap-2 p-1 text-start font-normal"
          variant="ghost"
          onPress={onPick}
        >
          <span className="flex min-w-0 flex-1 flex-col items-start">
            <SportTag sportKey={row.sportKey} />
            <span
              className={`type-small mt-1 block max-w-full truncate ${selected ? "font-bold" : "font-semibold"}`}
            >
              {row.name}
            </span>
            <span className="type-caption block text-muted tabular-nums">
              {t("console.sportsSettings.counts", {
                enrolled: row.activeEnrollments,
                teams: row.teamCount,
              })}
            </span>
          </span>
          {selected ? <Check aria-hidden className="size-4 shrink-0" /> : null}
        </Button>
        {canManage ? (
          <Switch
            aria-describedby={blocked ? reasonId : undefined}
            aria-label={t("console.sportsSettings.toggleLabel", { name: row.name })}
            isDisabled={blocked || toggle.mutation.isPending}
            isSelected={row.enabled}
            onChange={(on) =>
              toggle.mutate({
                resource: "sports",
                id: row.sportKey,
                values: { enabled: on },
                successNotification: () => ({
                  type: "success",
                  message: t("console.sportsSettings.toggled", {
                    name: row.name,
                    state: on
                      ? t("console.sportsSettings.stateEnabled")
                      : t("console.sportsSettings.stateOff"),
                  }),
                }),
              })
            }
          >
            <Switch.Content>
              <Switch.Control>
                <Switch.Thumb />
              </Switch.Control>
            </Switch.Content>
          </Switch>
        ) : (
          <EnabledChip enabled={row.enabled} />
        )}
      </div>
      {blocked ? (
        <p className="type-caption mt-1.5 flex items-start gap-1.5 text-muted" id={reasonId}>
          <Lock aria-hidden className="mt-0.5 size-3 shrink-0" />
          <span>{row.disableBlockedReason}</span>
        </p>
      ) : null}
    </div>
  );
}
