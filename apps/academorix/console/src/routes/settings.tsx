import { useT } from "@/components/i18n/i18n";
import { newIdempotencyKey, type AdminSportRow } from "@academorix/api";
import { TERMINOLOGY_KEYS, type Terminology } from "@academorix/domain";
import { useUpdate, type HttpError } from "@refinedev/core";
import { useMemo, useState } from "react";
import { useParams } from "react-router";

import { useRouteOverlay } from "@/components/dashboard/drawer";
import { CreateFlow, defineCreateFlow } from "@/components/dashboard/flows";
import { useSportList } from "@/components/dashboard/refine";
import { TERM_LABEL } from "@/components/dashboard/sports-settings-view";
import { Button } from "@heroui/react";

/*
 * /settings/sports/:sportKey — relabel a sport's words (RouteDrawer md over the sports
 * page). Empty fields keep the registry wording; labels never change behaviour.
 */

type TermValues = Record<keyof Terminology, string>;

function RestoreWording({ row, idempotencyKey }: { row: AdminSportRow; idempotencyKey: string }) {
  const t = useT();
  const overlay = useRouteOverlay();
  const update = useUpdate<AdminSportRow, HttpError>();
  if (!Object.keys(row.overrides).length) return null;
  return (
    <Button
      isPending={update.mutation.isPending}
      size="sm"
      variant="ghost"
      onPress={async () => {
        await update
          .mutateAsync({
            resource: "sports",
            id: row.sportKey,
            values: { terminology: {} },
            meta: { idempotencyKey: `${idempotencyKey}:restore` },
            successNotification: () => ({
              type: "success",
              message: t("console.settings.registryAgain", { name: row.name }),
            }),
          })
          .then(() => overlay.handleSuccess())
          .catch(() => undefined);
      }}
    >
      {t("console.settings.restoreRegistryWording")}
    </Button>
  );
}

export function SportTermsRoute() {
  const t = useT();
  const { sportKey } = useParams();
  const list = useSportList();
  const row = list.data?.sports.find((s) => s.sportKey === sportKey);
  const update = useUpdate<AdminSportRow, HttpError>();
  const [idempotencyKey] = useState(newIdempotencyKey);

  const flow = useMemo(
    () =>
      defineCreateFlow<TermValues, AdminSportRow>({
        id: "m1.sport-terms",
        resource: "sports",
        action: "edit",
        draft: false,
        tier: "drawer",
        module: "M1",
        title: row
          ? t("console.settings.relabelSport", { name: row.name })
          : t("console.settings.relabelFallback"),
        description: t("console.settings.leaveAFieldEmptyTo"),
        submitLabel: t("console.settings.saveTerminology"),
        review: false,
        initialValues: (r) =>
          Object.fromEntries(TERMINOLOGY_KEYS.map((k) => [k, r.overrides[k] ?? ""])) as TermValues,
        steps: [
          {
            id: "terms",
            title: t("console.settings.terminology"),
            fields: (r) =>
              TERMINOLOGY_KEYS.map((k) => ({
                name: k,
                label: t(TERM_LABEL[k]),
                kind: "text" as const,
                placeholder: r.defaults[k],
                validate: (v) =>
                  typeof v === "string" && v.trim().length > 32
                    ? t("console.settings.max32")
                    : null,
              })),
            render: ({ data }) => <RestoreWording idempotencyKey={idempotencyKey} row={data} />,
          },
        ],
      }),
    [row, idempotencyKey, t],
  );

  return (
    <CreateFlow
      data={row}
      flow={flow}
      onSubmit={async (v) => {
        const terminology: Partial<Terminology> = {};
        for (const k of TERMINOLOGY_KEYS) {
          const val = v[k]?.trim();
          if (val) terminology[k] = val;
        }
        await update.mutateAsync({
          resource: "sports",
          id: row!.sportKey,
          values: { terminology },
          meta: { idempotencyKey },
          successNotification: () => ({
            type: "success",
            message: t("console.settings.terminologySaved", { name: row!.name }),
          }),
          errorNotification: false,
        });
      }}
    />
  );
}
