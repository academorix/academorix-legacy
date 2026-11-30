import { notify } from "@/components/platform";
import type { FixtureDetail } from "@academorix/api";
import {
  useCancelFixture,
  useEnterFixtureResult,
  useFixture,
  useSessionStudio,
  useTeamTestBoard,
} from "@academorix/api/react";
import {
  formatSwimTime,
  sport,
  type FixtureResult,
  type GalaSwim,
  type Id,
} from "@academorix/domain";
import { Chip } from "@heroui/react";
import { useState } from "react";
import { Link, useParams } from "react-router";

import { DrawerFacts, ResourceDrawer, RouteDrawer, RouteOverlayForm } from "../drawer";
import { ConfirmDialog } from "../crud/confirm-dialog";
import { DetailSkeleton, ErrorNote } from "../ui";
import { moduleOn } from "@/functions/config.function";
import { useT } from "@/components/i18n/i18n";
import { useNow } from "@/hooks/use-now";
import { OutcomeChip, whenLabel } from "./fixtures-kit";
import { canReschedule, RescheduleFixture } from "./fixtures-reschedule";
import { ScoreEntry, ScorersEntry, SetsEntry } from "./fixtures-score-fields";
import { GalaEntry } from "./meet-entry";
import { DQ, galaSwimsToSave, resultSnapshot, swimKey } from "./meet-model";

// --- fixture drawer + result entry ---------------------------------------------------------------

export function FixtureDetailRoute() {
  const t = useT();
  const { fixtureId } = useParams();
  const q = useFixture(fixtureId as Id<"fixture">);
  return (
    <RouteDrawer kind="fixture" ariaLabel={t("console.rest.competition.fixture")} size="lg">
      {q.isError ? (
        <ResourceDrawer
          cancelLabel={t("console.rest.common.close")}
          title={t("console.rest.competition.fixture")}
        >
          <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
        </ResourceDrawer>
      ) : q.isPending ? (
        <ResourceDrawer
          cancelLabel={t("console.rest.common.close")}
          title={t("console.rest.competition.fixture")}
        >
          <DetailSkeleton label={t("console.rest.competition.loadingFixture")} rows={6} />
        </ResourceDrawer>
      ) : (
        <FixtureBody key={`${q.data.id}:${q.data.version}`} f={q.data} />
      )}
    </RouteDrawer>
  );
}

const num = (s: string) => (s.trim() === "" ? NaN : Number(s));

function FixtureBody({ f }: { f: FixtureDetail }) {
  const openedAt = useNow();
  const t = useT();
  const enter = useEnterFixtureResult();
  const cancel = useCancelFixture();
  const [cancelling, setCancelling] = useState(false);
  const studio = useSessionStudio(moduleOn("studio") ? f.eventId : null);
  const gala = f.format === "gala";
  // The team's last tests give a gala entry its seed hint; without access the hint is just absent.
  const board = useTeamTestBoard(gala && moduleOn("performance") ? f.team?.id : null);
  const sets = sport(f.sportKey).competition.result === "sets";
  const started = Date.parse(f.startsAt) <= openedAt;
  const canEnter = f.canEnterResult && started && f.status !== "cancelled";

  const [home, setHome] = useState(f.result?.kind === "score" ? String(f.result.home) : "");
  const [away, setAway] = useState(f.result?.kind === "score" ? String(f.result.away) : "");
  const [dHome, setDHome] = useState(
    f.result?.kind === "score" && f.result.decider ? String(f.result.decider.home) : "",
  );
  const [dAway, setDAway] = useState(
    f.result?.kind === "score" && f.result.decider ? String(f.result.decider.away) : "",
  );
  const [setRows, setSetRows] = useState<string[][]>(
    f.result?.kind === "sets"
      ? f.result.sets.map((s) => [String(s.home), String(s.away)])
      : [
          ["", ""],
          ["", ""],
          ["", ""],
        ],
  );
  const [scorers, setScorers] = useState<Record<string, string>>(
    Object.fromEntries(f.scorers.map((s) => [s.athleteId, String(s.count)])),
  );
  const [swims, setSwims] = useState<Record<string, string>>(
    Object.fromEntries(
      f.swims
        .filter((s) => s.athleteId)
        .map((s) => [
          swimKey(s.eventKey, s.athleteId!),
          s.timeS === null ? DQ : formatSwimTime(s.timeS),
        ]),
    ),
  );
  const [error, setError] = useState<string | null>(null);

  // Unsaved result entry: closing the drawer or navigating away asks first. Blank cells
  // don't count, so an untouched (or cleared back) form stays clean.
  const snapshot = resultSnapshot({ home, away, dHome, dAway, setRows, scorers, swims });
  const [saved, setSaved] = useState(snapshot);
  const isDirty = canEnter && snapshot !== saved;

  const ourEntry = f.home.ours ? f.home.entryId : f.away?.ours ? f.away.entryId : null;
  const level = home !== "" && home === away;

  const save = async () => {
    setError(null);
    try {
      let result: FixtureResult | undefined;
      let galaSwims: GalaSwim[] | undefined;
      if (gala) {
        // Keep the other clubs' swims; replace ours with what's typed here.
        const out = galaSwimsToSave(f, ourEntry!, swims);
        if ("invalid" in out) {
          setError(
            t("console.rest.competition.error.time", {
              raw: out.invalid.raw,
              name: out.invalid.name ?? t("console.rest.competition.aSwimmer"),
            }),
          );
          return;
        }
        galaSwims = out.swims;
      } else if (sets) {
        const filled = setRows.filter((r) => r[0] !== "" || r[1] !== "");
        result = {
          kind: "sets",
          sets: filled.map(([h, a]) => ({ home: num(h ?? ""), away: num(a ?? "") })),
        };
      } else {
        result = {
          kind: "score",
          home: num(home),
          away: num(away),
          decider:
            level && (dHome !== "" || dAway !== "") ? { home: num(dHome), away: num(dAway) } : null,
        };
      }
      const out = await enter.mutateAsync({
        fixtureId: f.id,
        version: f.version,
        result,
        swims: galaSwims,
        scorers: Object.entries(scorers)
          .filter(([, v]) => Number(v) > 0)
          .map(([athleteId, v]) => ({ athleteId: athleteId as Id<"athlete">, count: Number(v) })),
      });
      setSaved(snapshot);
      notify.success(t("console.rest.competition.saved"), {
        description: out.personalBests.length
          ? t("console.rest.competition.savedPbs", { count: out.personalBests.length })
          : t("console.rest.competition.savedHint"),
      });
    } catch (e) {
      notify.apiError(e);
    }
  };

  return (
    <ResourceDrawer
      secondary={
        // A cup tie is decided by its result, so it can't be cancelled (the server agrees).
        f.canManage && f.format !== "cup" && (f.status === "scheduled" || f.status === "postponed")
          ? [
              {
                label: t("console.rest.competition.cancelFixture"),
                variant: "danger-soft",
                onPress: () => setCancelling(true),
              },
            ]
          : undefined
      }
      cancelLabel={t("console.rest.common.close")}
      meta={
        <>
          <Chip size="sm" variant="soft">
            <Chip.Label>{f.roundLabel}</Chip.Label>
          </Chip>
          <OutcomeChip f={f} />
        </>
      }
      primary={
        f.canEnterResult
          ? {
              label:
                f.status === "completed"
                  ? t("console.rest.competition.updateResult")
                  : t("console.rest.competition.saveResult"),
              onPress: () => void save(),
              isPending: enter.isPending,
              isDisabled: !canEnter,
              access: { resource: "fixture-results", action: "edit" },
            }
          : undefined
      }
      subtitle={`${f.competitionName} · ${whenLabel(f.startsAt)}`}
      title={
        f.away
          ? t("console.rest.competition.versus", { home: f.home.name, away: f.away.name })
          : `${f.competitionName} — ${f.roundLabel}`
      }
    >
      <ConfirmDialog
        isOpen={cancelling}
        spec={{
          title: t("console.rest.competition.cancelFixtureTitle"),
          body: t("console.rest.competition.cancelFixtureBody"),
          confirmLabel: t("console.rest.competition.cancelFixture"),
        }}
        onConfirm={async () => {
          try {
            await cancel.mutateAsync({ fixtureId: f.id });
            notify.success(t("console.rest.competition.fixtureCancelled"));
          } catch (e) {
            notify.apiError(e);
          }
        }}
        onOpenChange={setCancelling}
      />
      {/* Enter doesn't save: the primary button is the only submit. */}
      <RouteOverlayForm
        className="space-y-6"
        id="fixture-result"
        isDirty={isDirty}
        onSubmit={() => undefined}
      >
        <DrawerFacts
          items={[
            { label: t("console.rest.competition.col.venue"), value: f.venue },
            {
              label: t("console.rest.competition.col.result"),
              value:
                f.scoreLabel ??
                (f.status === "completed"
                  ? t("console.rest.competition.recorded")
                  : t("console.rest.competition.toPlay")),
            },
            {
              label: t("console.rest.competition.schedule"),
              value: f.eventId ? (
                <Link className="text-accent hover:underline" to="/schedule/training">
                  {t("console.rest.competition.onSchedule")}
                </Link>
              ) : (
                t("console.rest.competition.notOnSchedule")
              ),
            },
            {
              label: t("console.rest.competition.lineup"),
              value: f.lineupId ? (
                <Link className="text-accent hover:underline" to={`/studio/lineups/${f.lineupId}`}>
                  {t("console.rest.competition.openInStudio")}
                </Link>
              ) : studio.data?.attachable.lineups.length ? (
                <span className="type-small">
                  {t("console.rest.competition.lineupsToAttach", {
                    count: studio.data.attachable.lineups.length,
                  })}
                </span>
              ) : f.eventId ? (
                <Link className="text-accent hover:underline" to="/studio">
                  {t("console.rest.competition.buildInStudio")}
                </Link>
              ) : (
                "—"
              ),
            },
          ]}
        />
        {!started && f.canEnterResult ? (
          <p className="type-small text-muted">{t("console.rest.competition.notStarted")}</p>
        ) : null}
        {f.canEnterResult || f.status === "completed" ? (
          gala ? (
            <GalaEntry
              board={board.data}
              disabled={!canEnter}
              f={f}
              swims={swims}
              onChange={setSwims}
            />
          ) : sets ? (
            <SetsEntry canEnter={canEnter} f={f} rows={setRows} onRows={setSetRows} />
          ) : (
            <>
              <ScoreEntry
                away={away}
                canEnter={canEnter}
                dAway={dAway}
                dHome={dHome}
                f={f}
                home={home}
                level={level}
                onAway={setAway}
                onDAway={setDAway}
                onDHome={setDHome}
                onHome={setHome}
              />
              <ScorersEntry canEnter={canEnter} f={f} scorers={scorers} onScorers={setScorers} />
            </>
          )
        ) : null}
        {error ? (
          <p className="type-small text-danger" role="alert">
            {error}
          </p>
        ) : null}
      </RouteOverlayForm>
      {/* A separate form: its own button moves the fixture; the drawer's key saves the result. */}
      {canReschedule(f) ? <RescheduleFixture f={f} /> : null}
    </ResourceDrawer>
  );
}
