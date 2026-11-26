import { PageState } from "@/components/platform/page-states";
import { EmptyState } from "@/components/platform/empty-state";
import { notify } from "@/components/platform";
import { SummaryTable } from "@/components/platform/summary-table";
import type { LadderChallengeView, LadderDetail, LadderRowView } from "@academorix/api";
import {
  useAddLadderPlayer,
  useAdminAthletes,
  useArchiveLadder,
  useChallengeLadderPlayer,
  useCreateLadder,
  useEnterLadderResult,
  useForfeitLadderChallenge,
  useLadder,
  useLadders,
  useRemoveLadderPlayer,
  useWithdrawLadderChallenge,
} from "@academorix/api/react";
import {
  DEFAULT_LADDER_RULES,
  REGISTRY_SPORTS,
  scoringStrategy,
  sport,
  type FixtureResult,
  type Id,
  type LadderChallengeStatus,
  type LadderWinRule,
  type SportKey,
} from "@academorix/domain";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";
import { Plus } from "@gravity-ui/icons";
import { Button, Card, Chip, Input, Label, TextField } from "@heroui/react";
import { useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router";

import { useT } from "@/lib/i18n";

import { KpiStrip, MetricKpi } from "../analytics";
import { ConfirmDialog } from "../crud/confirm-dialog";
import { ResourceTable, useResource, type ResourceColumn } from "../crud";
import { DrawerFacts, DrawerSection, ResourceDrawer, RouteDrawer } from "../drawer";
import { CreateFlow, defineCreateFlow } from "../flows";
import { formatDate } from "../format";
import { PageShell } from "../layout";
import { DetailSkeleton, ErrorNote } from "../ui";
import { PickSelect } from "../development/kit";

/*
 * Competition → Ladders (row 2.34)
 *   /competition/ladders              ladders (tennis, squash … any head-to-head sport)
 *   /competition/ladders/new          a ladder with its starting order and window rules (drawer flow)
 *   /competition/ladders/:ladderId    the order, open challenges, results (drawer)
 * A player challenges someone a few places above inside the ladder's window; the result goes
 * through the sport's scoring strategy and a challenger's win moves the order. What the caller
 * may do comes from the server (`canManage`, `canChallenge`, `canEnterResult`, `canWithdraw`).
 */

const CHALLENGE_STATUS: Record<LadderChallengeStatus, AcademorixMessageKey> = {
  open: "console.ladders.challenge.open",
  played: "console.ladders.challenge.played",
  forfeited: "console.ladders.challenge.forfeited",
  withdrawn: "console.ladders.challenge.withdrawn",
};

const WIN_RULE: Record<LadderWinRule, AcademorixMessageKey> = {
  swap: "console.ladders.rule.swap",
  leapfrog: "console.ladders.rule.leapfrog",
};

/** Sports a ladder can run: the scoring strategy decides a match between two players. */
const LADDER_SPORTS = REGISTRY_SPORTS.filter(
  (k) => scoringStrategy(sport(k).scoring).mode === "head_to_head",
);

// --- list ----------------------------------------------------------------------------------------

export function LaddersView() {
  const t = useT();
  const navigate = useNavigate();
  const q = useLadders({ status: "active" });
  const rows = q.data ?? [];
  const list = useResource({ noun: "ladder", plural: "ladders", module: "M11", list: q });
  const figure = (v: number) => (q.data ? v : q.isPending ? undefined : null);
  const canManage = rows.some((l) => l.canManage);

  const columns: readonly ResourceColumn<LadderRowView>[] = [
    {
      id: "name",
      header: t("console.ladders.col.ladder"),
      isPrimary: true,
      minWidth: 200,
      value: (l) => l.name,
      cell: (l) => (
        <span>
          <span className="font-semibold">{l.name}</span>
          <span className="type-small block text-muted">{sport(l.sportKey).name}</span>
        </span>
      ),
    },
    {
      id: "players",
      header: t("console.ladders.col.players"),
      align: "end",
      value: (l) => l.players,
    },
    {
      id: "open",
      header: t("console.ladders.col.open"),
      align: "end",
      value: (l) => l.openChallenges,
    },
    { id: "leader", header: t("console.ladders.col.leader"), value: (l) => l.leader ?? "—" },
  ];

  return (
    <PageShell
      actions={
        <Button onPress={() => void navigate("new")}>
          <Plus aria-hidden className="size-4" />
          {t("console.ladders.new")}
        </Button>
      }
      description={t("console.ladders.description")}
      title={t("console.ladders.title")}
      variant="list"
    >
      <div className="space-y-5">
        <KpiStrip label={t("console.ladders.figures")}>
          <MetricKpi label={t("console.ladders.kpi.ladders")} value={figure(rows.length)} />
          <MetricKpi
            label={t("console.ladders.kpi.players")}
            value={figure(rows.reduce((n, l) => n + l.players, 0))}
          />
          <MetricKpi
            label={t("console.ladders.kpi.open")}
            value={figure(rows.reduce((n, l) => n + l.openChallenges, 0))}
          />
        </KpiStrip>
        <PageState
          error={q.error}
          isPending={q.isPending}
          label={t("console.ladders.loading")}
          onRetry={() => void q.refetch()}
        >
          {rows.length === 0 ? (
            <Card>
              <EmptyState
                pictogram="programme-elite"
                title={t("console.ladders.empty")}
                why={t("console.ladders.emptyWhy")}
              />
            </Card>
          ) : (
            <ResourceTable
              ariaLabel={t("console.ladders.title")}
              columns={columns}
              csvFilename="ladders"
              empty={{ title: t("console.ladders.empty") }}
              getRowId={(l) => l.id}
              resource={list}
              // No selection (ACA-1221): a ladder only opens; there is nothing to do in bulk.
              selectable={false}
              onView={(l) => void navigate(l.id)}
            />
          )}
        </PageState>
        {!canManage && rows.length > 0 ? (
          <p className="type-small text-muted">{t("console.ladders.viewOnly")}</p>
        ) : null}
      </div>
    </PageShell>
  );
}

// --- create (drawer flow) ------------------------------------------------------------------------

type LadderValues = {
  name: string;
  sportKey: string | null;
  athleteIds: readonly string[];
  challengeRange: number;
  responseDays: number;
  rematchDays: number;
  maxOpen: number;
  onWin: string | null;
};

export function LadderCreateRoute() {
  const t = useT();
  const athletes = useAdminAthletes();
  const create = useCreateLadder();
  const athleteOptions = useMemo(
    () =>
      (athletes.data ?? []).map((r) => ({
        id: r.athlete.id as string,
        label: `${r.athlete.firstName} ${r.athlete.lastName}`,
        description: r.teams.map((tm) => tm.name).join(", "),
      })),
    [athletes.data],
  );
  const flow = useMemo(
    () =>
      defineCreateFlow<LadderValues, null>({
        id: "competition.ladder",
        resource: "ladders",
        tier: "drawer",
        module: "M11",
        title: t("console.ladders.newTitle"),
        submitLabel: t("console.ladders.create"),
        review: false,
        draft: false,
        initialValues: () => ({
          name: "",
          sportKey: LADDER_SPORTS[0] ?? null,
          athleteIds: [],
          ...DEFAULT_LADDER_RULES,
        }),
        steps: [
          {
            id: "ladder",
            title: t("console.ladders.details"),
            fields: () => [
              { kind: "text", name: "name", label: t("console.ladders.name"), required: true },
              {
                kind: "select",
                name: "sportKey",
                label: t("console.ladders.sport"),
                required: true,
                options: LADDER_SPORTS.map((k) => ({ id: k, label: sport(k).name })),
              },
              {
                kind: "multiselect",
                name: "athleteIds",
                label: t("console.ladders.startingOrder"),
                description: t("console.ladders.startingOrderHint"),
                options: athleteOptions,
                wide: true,
              },
              {
                kind: "number",
                name: "challengeRange",
                section: t("console.ladders.window"),
                label: t("console.ladders.challengeRange"),
                min: 1,
                max: 10,
                required: true,
              },
              {
                kind: "number",
                name: "responseDays",
                label: t("console.ladders.responseDays"),
                min: 1,
                max: 30,
                required: true,
              },
              {
                kind: "number",
                name: "rematchDays",
                label: t("console.ladders.rematchDays"),
                min: 0,
                max: 60,
                required: true,
              },
              {
                kind: "number",
                name: "maxOpen",
                label: t("console.ladders.maxOpen"),
                min: 1,
                max: 3,
                required: true,
              },
              {
                kind: "select",
                name: "onWin",
                label: t("console.ladders.onWin"),
                required: true,
                options: (Object.keys(WIN_RULE) as LadderWinRule[]).map((k) => ({
                  id: k,
                  label: t(WIN_RULE[k]),
                })),
              },
            ],
          },
        ],
      }),
    [t, athleteOptions],
  );
  return (
    <CreateFlow
      data={null}
      flow={flow}
      onSubmit={async (v: LadderValues, { idempotencyKey }) => {
        const d = await create.mutateAsync({
          idempotencyKey,
          name: v.name,
          sportKey: v.sportKey as SportKey,
          athleteIds: v.athleteIds as Id<"athlete">[],
          rules: {
            challengeRange: Number(v.challengeRange),
            responseDays: Number(v.responseDays),
            rematchDays: Number(v.rematchDays),
            maxOpen: Number(v.maxOpen),
            onWin: (v.onWin ?? "swap") as LadderWinRule,
          },
        });
        notify.success(t("console.ladders.created", { name: d.ladder.name }));
        return { to: `/competition/ladders/${d.ladder.id}` };
      }}
    />
  );
}

// --- detail (drawer) -----------------------------------------------------------------------------

export function LadderDetailRoute() {
  const t = useT();
  const { ladderId } = useParams();
  const q = useLadder(ladderId as Id<"ladder">);
  return (
    <RouteDrawer kind="ladder" ariaLabel={t("console.ladders.col.ladder")} size="xl">
      {q.isError ? (
        <ResourceDrawer
          cancelLabel={t("console.rest.common.close")}
          title={t("console.ladders.col.ladder")}
        >
          <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
        </ResourceDrawer>
      ) : q.isPending ? (
        <ResourceDrawer
          cancelLabel={t("console.rest.common.close")}
          title={t("console.ladders.col.ladder")}
        >
          <DetailSkeleton label={t("console.ladders.loading")} rows={8} />
        </ResourceDrawer>
      ) : (
        <LadderBody d={q.data} />
      )}
    </RouteDrawer>
  );
}

function LadderBody({ d }: { d: LadderDetail }) {
  const t = useT();
  const l = d.ladder;
  const archive = useArchiveLadder();
  const challenge = useChallengeLadderPlayer();
  const remove = useRemoveLadderPlayer();
  const add = useAddLadderPlayer();
  const withdraw = useWithdrawLadderChallenge();
  const forfeit = useForfeitLadderChallenge();
  const athletes = useAdminAthletes();
  const [archiving, setArchiving] = useState(false);
  const [removing, setRemoving] = useState<{ id: Id<"ladderPlayer">; name: string } | null>(null);
  const [resultFor, setResultFor] = useState<LadderChallengeView | null>(null);
  const [forfeiting, setForfeiting] = useState<LadderChallengeView | null>(null);
  const [joining, setJoining] = useState<string | null>(null);
  const nameOf = (id: string) => d.players.find((p) => p.id === id)?.athleteName ?? "—";
  const onLadder = new Set(d.players.map((p) => p.athleteId as string));
  const joinOptions = (athletes.data ?? [])
    .filter((r) => !onLadder.has(r.athlete.id))
    .map((r) => ({
      id: r.athlete.id as string,
      label: `${r.athlete.firstName} ${r.athlete.lastName}`,
    }));
  const open = d.challenges.filter((c) => c.status === "open");
  const decided = d.challenges.filter((c) => c.status !== "open");
  const run = (p: Promise<unknown>, ok: string) =>
    p.then(() => notify.success(ok)).catch((e: unknown) => notify.apiError(e));

  return (
    <ResourceDrawer
      cancelLabel={t("console.rest.common.close")}
      meta={
        <Chip size="sm" variant="soft">
          <Chip.Label>{sport(l.sportKey).name}</Chip.Label>
        </Chip>
      }
      secondary={
        l.canManage && l.status === "active"
          ? [
              {
                label: t("console.ladders.archive"),
                variant: "danger-soft",
                onPress: () => setArchiving(true),
              },
            ]
          : undefined
      }
      subtitle={t("console.ladders.subtitle", { players: l.players, open: l.openChallenges })}
      title={l.name}
    >
      <div className="space-y-6">
        <DrawerFacts
          items={[
            {
              label: t("console.ladders.challengeRange"),
              value: t("console.ladders.placesUp", { count: l.rules.challengeRange }),
            },
            {
              label: t("console.ladders.responseDays"),
              value: t("console.ladders.days", { count: l.rules.responseDays }),
            },
            {
              label: t("console.ladders.rematchDays"),
              value: t("console.ladders.days", { count: l.rules.rematchDays }),
            },
            { label: t("console.ladders.onWin"), value: t(WIN_RULE[l.rules.onWin]) },
          ]}
        />
        <DrawerSection
          action={
            l.canManage && l.status === "active" ? (
              <span className="flex items-end gap-2">
                <PickSelect
                  className="w-56"
                  label={t("console.ladders.addPlayer")}
                  options={joinOptions}
                  value={joining}
                  onChange={setJoining}
                />
                <Button
                  isDisabled={!joining}
                  isPending={add.isPending}
                  size="sm"
                  onPress={() =>
                    void run(
                      add.mutateAsync({ id: l.id, athleteId: joining as Id<"athlete"> }),
                      t("console.ladders.playerAdded"),
                    ).then(() => setJoining(null))
                  }
                >
                  {t("console.ladders.add")}
                </Button>
              </span>
            ) : undefined
          }
          title={t("console.ladders.order")}
        >
          {d.players.length === 0 ? (
            <EmptyState title={t("console.ladders.noPlayers")} />
          ) : (
            <SummaryTable
              caption={t("console.ladders.order")}
              columns={[
                {
                  id: "pos",
                  header: t("console.ladders.col.place"),
                  align: "end",
                  cell: (p) => <span className="tabular-nums">{p.position}</span>,
                },
                {
                  id: "name",
                  header: t("console.ladders.col.player"),
                  cell: (p) => <span className="font-semibold">{p.athleteName}</span>,
                },
                {
                  id: "record",
                  header: t("console.ladders.col.record"),
                  cell: (p) => t("console.ladders.record", { won: p.won, played: p.played }),
                },
                {
                  id: "challenge",
                  header: t("console.ladders.col.challenge"),
                  cell: (p) =>
                    p.canChallenge.length ? (
                      <span className="flex flex-wrap gap-1">
                        {p.canChallenge.map((target) => (
                          <Button
                            key={target}
                            aria-label={t("console.ladders.challengeAria", {
                              challenger: p.athleteName,
                              defender: nameOf(target),
                            })}
                            isPending={challenge.isPending}
                            size="sm"
                            variant="tertiary"
                            onPress={() =>
                              void run(
                                challenge.mutateAsync({
                                  id: l.id,
                                  challengerId: p.id,
                                  defenderId: target,
                                }),
                                t("console.ladders.challenged"),
                              )
                            }
                          >
                            {t("console.ladders.challengeWho", { name: nameOf(target) })}
                          </Button>
                        ))}
                      </span>
                    ) : (
                      <span className="type-small text-muted">—</span>
                    ),
                },
                {
                  id: "remove",
                  header: t("console.ladders.col.actions"),
                  cell: (p) =>
                    l.canManage && l.status === "active" ? (
                      <Button
                        aria-label={t("console.ladders.removeAria", { name: p.athleteName })}
                        size="sm"
                        variant="danger-soft"
                        onPress={() => setRemoving({ id: p.id, name: p.athleteName })}
                      >
                        {t("console.ladders.remove")}
                      </Button>
                    ) : null,
                },
              ]}
              getRowId={(p) => p.id}
              rows={d.players}
            />
          )}
        </DrawerSection>
        <DrawerSection title={t("console.ladders.openChallenges")}>
          {open.length === 0 ? (
            <p className="type-small text-muted">{t("console.ladders.noOpen")}</p>
          ) : (
            <ul className="space-y-2">
              {open.map((c) => (
                <li
                  key={c.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-surface border border-separator bg-surface p-3"
                >
                  <span>
                    <span className="font-semibold">
                      {t("console.ladders.versus", {
                        challenger: `${c.challengerName} (${c.challengerPosition})`,
                        defender: `${c.defenderName} (${c.defenderPosition})`,
                      })}
                    </span>
                    <span className="type-small block text-muted">
                      {t("console.ladders.playBy", { date: formatDate(c.playBy.slice(0, 10)) })}
                      {c.overdue ? ` · ${t("console.ladders.overdue")}` : ""}
                    </span>
                  </span>
                  <span className="flex flex-wrap gap-1">
                    {c.canEnterResult ? (
                      <Button size="sm" onPress={() => setResultFor(c)}>
                        {t("console.ladders.enterResult")}
                      </Button>
                    ) : null}
                    {c.canEnterResult ? (
                      <Button size="sm" variant="tertiary" onPress={() => setForfeiting(c)}>
                        {t("console.ladders.walkover")}
                      </Button>
                    ) : null}
                    {c.canWithdraw ? (
                      <Button
                        size="sm"
                        variant="danger-soft"
                        onPress={() =>
                          void run(
                            withdraw.mutateAsync({ challengeId: c.id, version: c.version }),
                            t("console.ladders.withdrawn"),
                          )
                        }
                      >
                        {t("console.ladders.withdraw")}
                      </Button>
                    ) : null}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </DrawerSection>
        <DrawerSection title={t("console.ladders.results")}>
          {decided.length === 0 ? (
            <p className="type-small text-muted">{t("console.ladders.noResults")}</p>
          ) : (
            <SummaryTable
              caption={t("console.ladders.results")}
              columns={[
                {
                  id: "match",
                  header: t("console.ladders.col.match"),
                  cell: (c) =>
                    t("console.ladders.versus", {
                      challenger: c.challengerName,
                      defender: c.defenderName,
                    }),
                },
                {
                  id: "score",
                  header: t("console.ladders.col.score"),
                  cell: (c) => <span className="type-data">{c.scoreLabel ?? "—"}</span>,
                },
                {
                  id: "winner",
                  header: t("console.ladders.col.winner"),
                  cell: (c) =>
                    c.winner === "challenger"
                      ? c.challengerName
                      : c.winner === "defender"
                        ? c.defenderName
                        : "—",
                },
                {
                  id: "status",
                  header: t("console.ladders.col.status"),
                  cell: (c) => (
                    <Chip size="sm" variant="soft">
                      <Chip.Label>{t(CHALLENGE_STATUS[c.status])}</Chip.Label>
                    </Chip>
                  ),
                },
                {
                  id: "when",
                  header: t("console.ladders.col.when"),
                  cell: (c) => (c.decidedAt ? formatDate(c.decidedAt.slice(0, 10)) : "—"),
                },
              ]}
              getRowId={(c) => c.id}
              rows={decided}
            />
          )}
        </DrawerSection>
      </div>
      <ConfirmDialog
        isOpen={archiving}
        spec={{
          title: t("console.ladders.archiveTitle", { name: l.name }),
          body: t("console.ladders.archiveBody"),
          confirmLabel: t("console.ladders.archive"),
        }}
        onConfirm={() => run(archive.mutateAsync({ id: l.id }), t("console.ladders.archived"))}
        onOpenChange={setArchiving}
      />
      <ConfirmDialog
        isOpen={removing !== null}
        spec={{
          title: t("console.ladders.removeTitle", { name: removing?.name ?? "" }),
          body: t("console.ladders.removeBody"),
          confirmLabel: t("console.ladders.remove"),
        }}
        onConfirm={() =>
          removing
            ? run(
                remove.mutateAsync({ id: l.id, playerId: removing.id }),
                t("console.ladders.removed"),
              )
            : undefined
        }
        onOpenChange={(o) => !o && setRemoving(null)}
      />
      <ConfirmDialog
        isOpen={forfeiting !== null}
        spec={{
          title: t("console.ladders.walkoverTitle"),
          body: forfeiting
            ? t("console.ladders.walkoverBody", {
                defender: forfeiting.defenderName,
                challenger: forfeiting.challengerName,
              })
            : "",
          confirmLabel: t("console.ladders.walkover"),
        }}
        onConfirm={() =>
          forfeiting
            ? run(
                forfeit.mutateAsync({
                  challengeId: forfeiting.id,
                  version: forfeiting.version,
                  by: "defender",
                }),
                t("console.ladders.recorded"),
              )
            : undefined
        }
        onOpenChange={(o) => !o && setForfeiting(null)}
      />
      {resultFor ? (
        <ResultDialog c={resultFor} sportKey={l.sportKey} onClose={() => setResultFor(null)} />
      ) : null}
    </ResourceDrawer>
  );
}

// --- result entry --------------------------------------------------------------------------------

function NumberField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <TextField className="w-20" value={value} onChange={onChange}>
      <Label className="type-small">{label}</Label>
      <Input inputMode="numeric" />
    </TextField>
  );
}

/** Sets for a sets sport, a score otherwise; the challenger is first (home). */
function ResultDialog({
  c,
  sportKey,
  onClose,
}: {
  c: LadderChallengeView;
  sportKey: SportKey;
  onClose: () => void;
}) {
  const t = useT();
  const enter = useEnterLadderResult();
  const sets = scoringStrategy(sport(sportKey).scoring).result === "sets";
  const [rows, setRows] = useState<{ home: string; away: string }[]>(
    sets
      ? [
          { home: "", away: "" },
          { home: "", away: "" },
          { home: "", away: "" },
        ]
      : [{ home: "", away: "" }],
  );
  const [decider, setDecider] = useState({ home: "", away: "" });
  const n = (s: string) => Number.parseInt(s, 10);
  const level = !sets && rows[0]!.home !== "" && n(rows[0]!.home) === n(rows[0]!.away);

  const result = (): FixtureResult => {
    if (sets)
      return {
        kind: "sets",
        sets: rows
          .filter((r) => r.home !== "" && r.away !== "")
          .map((r) => ({ home: n(r.home), away: n(r.away) })),
      };
    return {
      kind: "score",
      home: n(rows[0]!.home),
      away: n(rows[0]!.away),
      decider: level ? { home: n(decider.home), away: n(decider.away) } : null,
    };
  };

  return (
    <ConfirmDialog
      isOpen
      spec={{
        title: t("console.ladders.enterResult"),
        confirmLabel: t("console.ladders.saveResult"),
        tone: "default",
        body: (
          <div className="space-y-3">
            <p className="type-small">
              {t("console.ladders.resultBody", {
                challenger: c.challengerName,
                defender: c.defenderName,
              })}
            </p>
            {rows.map((r, i) => (
              <div key={i} className="flex items-end gap-2">
                <NumberField
                  label={sets ? t("console.ladders.setChallenger", { n: i + 1 }) : c.challengerName}
                  value={r.home}
                  onChange={(v) => setRows(rows.map((x, k) => (k === i ? { ...x, home: v } : x)))}
                />
                <NumberField
                  label={sets ? t("console.ladders.setDefender", { n: i + 1 }) : c.defenderName}
                  value={r.away}
                  onChange={(v) => setRows(rows.map((x, k) => (k === i ? { ...x, away: v } : x)))}
                />
              </div>
            ))}
            {sets && rows.length < 5 ? (
              <Button
                size="sm"
                variant="tertiary"
                onPress={() => setRows([...rows, { home: "", away: "" }])}
              >
                {t("console.ladders.addSet")}
              </Button>
            ) : null}
            {level ? (
              <div className="flex items-end gap-2">
                <NumberField
                  label={t("console.ladders.deciderChallenger")}
                  value={decider.home}
                  onChange={(v) => setDecider({ ...decider, home: v })}
                />
                <NumberField
                  label={t("console.ladders.deciderDefender")}
                  value={decider.away}
                  onChange={(v) => setDecider({ ...decider, away: v })}
                />
              </div>
            ) : null}
          </div>
        ),
      }}
      onConfirm={async () => {
        try {
          await enter.mutateAsync({ challengeId: c.id, version: c.version, result: result() });
        } catch (e) {
          notify.apiError(e);
          throw e;
        }
        notify.success(t("console.ladders.recorded"));
      }}
      onOpenChange={(o) => !o && onClose()}
    />
  );
}
