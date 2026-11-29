/** A meet: the events of a multi-event day, who entered and the results recorded so far. */
import type { CompetitionDetail, FixtureView } from "@academorix/api";
import { useFixture } from "@academorix/api/react";
import { Button, Chip } from "@heroui/react";
import { ChevronDown, ChevronUp } from "@gravity-ui/icons";
import { useState } from "react";
import { Link } from "react-router";

import { EmptyState } from "@/components/platform/empty-state";
import { useT } from "@/components/i18n/i18n";
import { formatDate } from "../format";
import { DetailSkeleton, ErrorNote } from "../ui";
import { summariseMeet } from "./meet-model";

function MeetEvents({ fixture }: { fixture: FixtureView }) {
  const t = useT();
  const q = useFixture(fixture.id);
  if (q.isError) return <ErrorNote error={q.error} onRetry={() => void q.refetch()} />;
  if (q.isPending)
    return <DetailSkeleton label={t("console.rest.competition.loadingFixture")} rows={3} />;
  const events = summariseMeet(q.data.galaEvents, q.data.swims);
  if (events.length === 0)
    return <p className="type-small text-muted">{t("console.rest.competition.meet.noEvents")}</p>;
  return (
    <ul className="divide-y divide-separator">
      {events.map((e) => (
        <li key={e.key} className="flex flex-wrap items-center gap-2 py-1.5 type-small">
          <span className="min-w-0 flex-1 font-medium">{e.label}</span>
          <span className="text-muted tabular-nums">
            {t("console.rest.competition.meet.entered", { count: e.entered })}
          </span>
          <span className={e.winner?.ours ? "font-medium" : undefined}>
            {e.winner
              ? t("console.rest.competition.meet.winner", {
                  name: e.winner.name,
                  mark: e.winner.formatted,
                })
              : t("console.rest.competition.meet.noResult")}
          </span>
          {e.pbs > 0 ? (
            <Chip color="success" size="sm" variant="soft">
              <Chip.Label>{t("console.rest.competition.meet.pbs", { count: e.pbs })}</Chip.Label>
            </Chip>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

function MeetDay({ fixture }: { fixture: FixtureView }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const Icon = open ? ChevronUp : ChevronDown;
  return (
    <section
      aria-label={fixture.roundLabel}
      className="space-y-2 rounded-surface border border-separator p-3"
    >
      <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-0 flex-1">
          <h3 className="type-label">{fixture.roundLabel}</h3>
          <p className="type-small text-muted">
            {formatDate(fixture.startsAt.slice(0, 10))} · {fixture.venue}
          </p>
        </div>
        <Link
          className="type-small text-accent hover:underline"
          to={`/competition/fixtures/${fixture.id}`}
        >
          {fixture.canEnterResult
            ? t("console.rest.competition.meet.enter")
            : t("console.rest.competition.meet.open")}
        </Link>
        <Button
          aria-expanded={open}
          aria-label={t("console.rest.competition.meet.toggle", { name: fixture.roundLabel })}
          size="sm"
          variant="tertiary"
          onPress={() => setOpen((v) => !v)}
        >
          <Icon aria-hidden className="size-4" />
          {open ? t("console.rest.competition.meet.hide") : t("console.rest.competition.meet.show")}
        </Button>
      </div>
      {open ? <MeetEvents fixture={fixture} /> : null}
    </section>
  );
}

export function MeetPanel({ d }: { d: CompetitionDetail }) {
  const t = useT();
  const days = d.rounds.flatMap((r) => r.fixtures);
  if (days.length === 0)
    return (
      <EmptyState
        title={t("console.rest.competition.meet.emptyTitle")}
        why={t("console.rest.competition.meet.emptyBody")}
      />
    );
  return (
    <div className="space-y-3">
      <p className="type-small text-muted">
        {t("console.rest.competition.meet.programme", { count: d.galaEvents.length })}
      </p>
      {days.map((f) => (
        <MeetDay key={f.id} fixture={f} />
      ))}
    </div>
  );
}
