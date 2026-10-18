import { EmptyState } from "@/components/platform/empty-state";
import { useT } from "@/lib/i18n";
import { newIdempotencyKey } from "@academorix/api";
import type { Branch, Id, SportKey } from "@academorix/domain";
import { useCreate, useOne, useUpdate, type HttpError } from "@refinedev/core";
import { useMemo, useState } from "react";
import { useParams } from "react-router";

import {
  branchFlow,
  CreateFlow,
  defineCreateFlow,
  type BranchFlowValues,
} from "@/components/dashboard/flows";
import { useStructure, type BranchRecord } from "@/components/dashboard/refine";

/*
 * Structure overlays (children of /structure):
 *   branches/new        RouteFocusSheet — stepped create (Details → Region & currency →
 *                       Sports & facilities → Review)
 *   branches/:id        the branch page (components/dashboard/branch/branch-page.tsx)
 *   branches/:id/edit   RouteDrawer md — over the branch page
 */

const toVariables = (v: BranchFlowValues) => ({
  organizationScopeId: v.organizationScopeId as Id<"scope">,
  regionId: v.regionId as Id<"region">,
  name: v.name.trim(),
  address: v.address.trim(),
  city: v.city.trim(),
  sports: v.sports as SportKey[],
  capacity: v.capacity,
  facilities: v.facilities
    .split("\n")
    .map((f) => f.trim())
    .filter(Boolean),
});

export function BranchCreateRoute() {
  const t = useT();
  const flow = useMemo(() => branchFlow(t), [t]);
  const structure = useStructure();
  const create = useCreate<Branch, HttpError>();

  return (
    <CreateFlow
      data={structure.data}
      flow={flow}
      // The flow's key survives a refresh and a failed attempt: a retry replays, never duplicates.
      onSubmit={async (v, { idempotencyKey }) => {
        const { data } = await create.mutateAsync({
          resource: "branches",
          values: toVariables(v),
          meta: { idempotencyKey },
          successNotification: () => ({
            type: "success",
            message: t("console.structure.added", { name: v.name.trim() }),
          }),
          errorNotification: false,
        });
        return { to: `/academy/organizations/branches/${data.scopeId}` };
      }}
    />
  );
}

function useBranch(id: string | undefined) {
  const { query, result } = useOne<BranchRecord, HttpError>({
    resource: "branches",
    id: id ?? "",
    queryOptions: { enabled: Boolean(id) },
    errorNotification: false,
  });
  return { query, branch: result };
}

export function BranchEditRoute() {
  const t = useT();
  const createFlow = useMemo(() => branchFlow(t), [t]);
  const { id } = useParams();
  const { branch: node } = useBranch(id);
  const update = useUpdate<Branch, HttpError>();
  const [idempotencyKey] = useState(newIdempotencyKey);

  const flow = useMemo(
    () =>
      defineCreateFlow<BranchFlowValues, NonNullable<typeof node>>({
        id: "m1.branch.edit",
        resource: "branches",
        action: "edit",
        tier: "drawer",
        module: "M1",
        title: node
          ? t("console.structure.editBranch", { branch: node.branch.name })
          : t("console.structure.editBranchFallback"),
        description: t("console.structure.changesApplyToFutureBookings"),
        submitLabel: t("console.structure.saveChanges"),
        review: false,
        initialValues: (n) => ({
          name: n.branch.name,
          organizationScopeId: n.branch.organizationScopeId,
          address: n.branch.address,
          city: n.branch.city,
          regionId: n.branch.regionId,
          sports: [...n.branch.sports],
          capacity: n.branch.capacity,
          facilities: n.branch.facilities.join("\n"),
        }),
        steps: [
          {
            id: "branch",
            title: t("console.analytics.branches.branch"),
            // The create flow's fields. A new organization moves the branch with its teams (the
            // API rewrites every scope path below it).
            fields: (n, v) => createFlow.steps.flatMap((s) => s.fields?.(n.structure, v) ?? []),
          },
        ],
      }),
    [node, t, createFlow],
  );

  return (
    <CreateFlow
      data={node}
      flow={flow}
      size="md"
      onSubmit={async (v) => {
        await update.mutateAsync({
          resource: "branches",
          id: id!,
          values: toVariables(v),
          meta: { idempotencyKey },
          successNotification: () => ({
            type: "success",
            message: t("console.seasons.saved", { name: v.name.trim() }),
          }),
          errorNotification: false,
        });
      }}
    />
  );
}
