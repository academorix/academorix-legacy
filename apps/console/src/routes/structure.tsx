import { useT } from "@/lib/i18n";
import { newIdempotencyKey } from "@academorix/api";
import type { Branch, Id, SportKey } from "@academorix/domain";
import { ArrowRight, MapPin, Pencil } from "@gravity-ui/icons";
import { Button, Chip } from "@heroui/react";
import { useCreate, useOne, useUpdate, type HttpError } from "@refinedev/core";
import { useMemo, useState } from "react";
import { Outlet, useNavigate, useParams } from "react-router";

import {
  DrawerFacts,
  DrawerSection,
  ResourceDrawer,
  RouteDrawer,
  StackedDrawer,
  useStackedOverlay,
} from "@/components/dashboard/drawer";
import {
  branchFlow,
  CreateFlow,
  defineCreateFlow,
  type BranchFlowValues,
} from "@/components/dashboard/flows";
import { HistoryTab } from "@/components/dashboard/audit";
import { LEVEL_KEY } from "@/components/dashboard/labels";
import { SportTag } from "@/components/dashboard/programme";
import { useStructure, type BranchRecord } from "@/components/dashboard/refine";
import { ErrorNote, EmptyNote, RowsSkeleton } from "@/components/dashboard/ui";
import { formatBps } from "@/components/dashboard/format";
import { SummaryTable } from "@/components/platform/summary-table";

/*
 * Structure overlays (children of /structure):
 *   branches/new        RouteFocusSheet — stepped create (Details → Region & currency →
 *                       Sports & facilities → Review)
 *   branches/:id        RouteDrawer lg — branch detail; "View teams" stacks an xl drawer
 *   branches/:id/edit   RouteDrawer md — nested over the detail drawer
 */

const bps = formatBps;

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
  // One key per open: a retry after a network failure replays instead of duplicating.
  const [idempotencyKey] = useState(newIdempotencyKey);

  return (
    <CreateFlow
      data={structure.data}
      flow={flow}
      onSubmit={async (v) => {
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
        return { to: `/structure/branches/${data.scopeId}` };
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

export function BranchDetailRoute() {
  const t = useT();
  const { id } = useParams();
  return (
    <RouteDrawer ariaLabel={t("console.analytics.branches.branch")} size="lg">
      <BranchDetail id={id} />
      {/* branches/:id/edit renders here — nested over this drawer. */}
      <Outlet />
    </RouteDrawer>
  );
}

function BranchDetail({ id }: { id: string | undefined }) {
  const tr = useT();
  const navigate = useNavigate();
  const stack = useStackedOverlay();
  const { query, branch: node } = useBranch(id);

  if (query.isError)
    return (
      <ResourceDrawer
        cancelLabel={tr("console.goals.close")}
        title={tr("console.analytics.branches.branch")}
      >
        <ErrorNote error={query.error} onRetry={() => void query.refetch()} />
      </ResourceDrawer>
    );
  if (!node)
    return (
      <ResourceDrawer
        cancelLabel={tr("console.goals.close")}
        title={tr("console.analytics.branches.branch")}
      >
        <RowsSkeleton label={tr("console.common.loading.branch")} rows={6} />
      </ResourceDrawer>
    );

  const b = node.branch;
  const r = node.region;
  const t = node.structure.terminology;

  return (
    <>
      <ResourceDrawer
        cancelLabel={tr("console.goals.close")}
        meta={
          <>
            <Chip size="sm" variant="soft">
              <MapPin aria-hidden className="size-3" />
              <Chip.Label>
                {b.city} · {r.name}
              </Chip.Label>
            </Chip>
            <Chip size="sm" variant="soft">
              <Chip.Label className="type-data">{r.currency}</Chip.Label>
            </Chip>
            {b.sports.map((s) => (
              <SportTag key={s} sportKey={s} />
            ))}
          </>
        }
        primary={{
          label: tr("console.structure.editBranch", { branch: t.branch.toLowerCase() }),
          icon: <Pencil aria-hidden className="size-4" />,
          onPress: () => void navigate("edit"),
          access: { resource: "branches", action: "edit" },
        }}
        subtitle={
          <>
            {node.organizationName} · <span className="font-mono text-xs">{node.path}</span>
          </>
        }
        title={b.name}
      >
        <div className="space-y-6">
          <DrawerFacts
            items={[
              { label: tr("console.care.safety.settings.region"), value: r.name },
              {
                label: tr("console.commerce.discounts.field.currency"),
                value: <span className="type-data">{r.currency}</span>,
              },
              {
                label: tr("console.commerce.orderCreate.quote.vat"),
                value: <span className="type-data">{bps(r.taxBps)}</span>,
              },
              { label: tr("console.structure.locale"), value: `${r.locale} · ${r.timezone}` },
              {
                label: tr("console.rest.facilities.col.capacity"),
                value: (
                  <span className="type-data">
                    {node.athleteCount}
                    {b.capacity !== null ? ` / ${b.capacity}` : ""}
                  </span>
                ),
              },
              {
                label: tr("console.structure.teamsThisSeason", { teams: t.teams }),
                value: <span className="type-data">{node.teamCount}</span>,
              },
            ]}
          />
          <DrawerSection title={tr("console.settings.general.address")}>
            <p>{b.address || "—"}</p>
            <p className="text-muted">{b.city}</p>
          </DrawerSection>
          <DrawerSection title={tr("console.commerce.kit.caseCategory.facilities")}>
            {b.facilities.length ? (
              <ul className="list-disc space-y-1 ps-5">
                {b.facilities.map((f) => (
                  <li key={f}>{f}</li>
                ))}
              </ul>
            ) : (
              <p className="type-small text-muted">{tr("console.structure.noneListed")}</p>
            )}
          </DrawerSection>
          <DrawerSection
            action={
              node.teams.length ? (
                <Button
                  size="sm"
                  variant="secondary"
                  onPress={() => stack.setIsOpen("teams", true)}
                >
                  {tr("console.structure.viewTeams", { teams: t.teams.toLowerCase() })}
                  <ArrowRight aria-hidden className="size-4 rtl:-scale-x-100" />
                </Button>
              ) : null
            }
            title={t.teams}
          >
            {node.teams.length ? (
              <p className="type-small text-muted">
                {tr("console.structure.countInActive", {
                  count: node.teams.length,
                  unit: node.teams.length === 1 ? t.team.toLowerCase() : t.teams.toLowerCase(),
                })}
              </p>
            ) : (
              <p className="type-small text-muted">
                {tr("console.structure.noTeamsYet", { teams: t.teams.toLowerCase() })}
              </p>
            )}
          </DrawerSection>
          <DrawerSection title={tr("console.athletes.profile.tab.history")}>
            <HistoryTab id={b.scopeId} limit={8} targetType="branch" />
          </DrawerSection>
        </div>
      </ResourceDrawer>

      <StackedDrawer
        ariaLabel={tr("console.structure.teamsAt", { teams: t.teams, branch: b.name })}
        id="teams"
        size="xl"
      >
        <ResourceDrawer
          cancelLabel={tr("console.goals.close")}
          subtitle={tr("console.structure.countInSeasons", { count: node.teams.length })}
          title={tr("console.structure.teamsAt", { teams: t.teams, branch: b.name })}
        >
          {node.teams.length === 0 ? (
            <EmptyNote title={tr("console.structure.noTeams", { teams: t.teams.toLowerCase() })} />
          ) : (
            <SummaryTable
              caption={tr("console.structure.teamsAt", { teams: t.teams, branch: b.name })}
              columns={[
                {
                  id: "team",
                  header: t.team,
                  cell: (tm) => <span className="font-semibold">{tm.team.name}</span>,
                },
                {
                  id: "sport",
                  header: tr("console.athletes.list.sport"),
                  cell: (tm) => <SportTag sportKey={tm.team.sportKey} />,
                },
                {
                  id: "ageGroup",
                  header: tr("console.athletes.register.ageGroup"),
                  cell: (tm) => tm.team.ageGroup,
                },
                {
                  id: "level",
                  header: tr("console.care.safety.settings.level"),
                  cell: (tm) => tr(LEVEL_KEY[tm.team.level]),
                },
                {
                  id: "season",
                  header: tr("console.athletes.rosters.season"),
                  cell: (tm) => <span className="text-sm">{tm.seasonName}</span>,
                },
                {
                  id: "athletes",
                  header: t.athletes,
                  align: "end",
                  cell: (tm) => (
                    <span className="type-data">
                      {tm.athleteCount}/{tm.team.capacity}
                    </span>
                  ),
                },
                {
                  id: "headCoach",
                  header: tr("console.onb.staff.role.head_coach"),
                  cell: (tm) => (
                    <span className="text-sm">
                      {tm.headCoach ?? (
                        <span className="text-muted">
                          {tr("console.athletes.rosters.noHeadCoach")}
                        </span>
                      )}
                    </span>
                  ),
                },
              ]}
              minWidth={760}
              rows={node.teams}
              getRowId={(tm) => tm.team.id}
            />
          )}
        </ResourceDrawer>
      </StackedDrawer>
    </>
  );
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
            // The create flow's fields, minus the organization (moving a branch re-homes its
            // scope subtree — refused by the API).
            fields: (n, v) =>
              createFlow.steps
                .flatMap((s) => s.fields?.(n.structure, v) ?? [])
                .filter((f) => f.name !== "organizationScopeId"),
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
