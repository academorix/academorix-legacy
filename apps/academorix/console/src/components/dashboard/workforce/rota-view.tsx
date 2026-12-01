import type { WorkforceShift } from "@academorix/api";
import { useWorkforceShifts } from "@academorix/api/react";
import { Chip, Input, Label, TextField } from "@heroui/react";
import { useMemo } from "react";
import { useSearchParams } from "react-router";

import { PageState } from "@/components/platform/page-states";
import { useT } from "@/components/i18n/i18n";

import { academyToday, formatDate, formatTimeRange } from "../datetime";
import { PageShell } from "../layout";
import { EnumCombobox } from "../pickers";
import { addDays, isIsoDate, today, useStaffNames, useVenueNames } from "./kit";

/*
 * Workforce → Duty rota (`/workforce/rota`, R1-113 `DutyRota`): seven days of shifts from a start
 * day (`?from=`, default today; `?venue=`), each with who is on it. Read-only here: the rota is
 * planned, published and assigned through the rota endpoints (templates, plan check, publish), and
 * the server narrows it to the venues the person reaches.
 */

const DAYS = 7;

export function WorkforceRotaView() {
  const t = useT();
  const [params, setParams] = useSearchParams();
  const asked = params.get("from");
  const from = isIsoDate(asked) ? asked : today();
  const venue = params.get("venue");
  const venues = useVenueNames();
  const names = useStaffNames();
  const q = useWorkforceShifts({
    from: `${addDays(from, -1)}T12:00:00Z`,
    to: `${addDays(from, DAYS)}T12:00:00Z`,
    venueId: venue ?? undefined,
    limit: 100,
  });
  const days = useMemo(() => {
    const byDay = new Map<string, WorkforceShift[]>();
    for (let i = 0; i < DAYS; i++) byDay.set(addDays(from, i), []);
    for (const s of q.data?.items ?? []) byDay.get(academyToday(new Date(s.startsAt)))?.push(s);
    return [...byDay.entries()].map(([day, shifts]) => ({
      day,
      shifts: shifts.sort((a, b) => a.startsAt.localeCompare(b.startsAt)),
    }));
  }, [q.data, from]);
  const count = days.reduce((n, d) => n + d.shifts.length, 0);

  const setParam = (key: string, value: string | null) =>
    setParams(
      (p) => {
        const out = new URLSearchParams(p);
        if (value) out.set(key, value);
        else out.delete(key);
        return out;
      },
      { replace: true },
    );

  return (
    <PageShell
      description={t("console.workforce.rota.hint")}
      title={t("console.workforce.rota.title")}
      variant="list"
    >
      <div className="space-y-5">
        <div className="flex flex-wrap items-end gap-3">
          <TextField
            className="w-48"
            type="date"
            value={from}
            onChange={(v) => setParam("from", isIsoDate(v) && v !== today() ? v : null)}
          >
            <Label>{t("console.workforce.rota.from")}</Label>
            <Input />
          </TextField>
          <div className="w-56">
            <EnumCombobox
              allLabel={t("console.workforce.allVenues")}
              isLoading={venues.isLoading}
              label={t("console.workforce.venue")}
              options={venues.options}
              value={venue}
              onChange={(v) => setParam("venue", v)}
            />
          </div>
        </div>
        <PageState
          count={q.data ? count : undefined}
          empty={{
            title: t("console.workforce.rota.empty"),
            why: t("console.workforce.rota.emptyHint", {
              from: formatDate(from),
              to: formatDate(addDays(from, DAYS - 1)),
            }),
          }}
          error={q.error}
          isPending={q.isPending}
          label={t("console.workforce.rota.loading")}
          rows={5}
          onRetry={() => void q.refetch()}
        >
          <div className="space-y-5">
            {days.map(({ day, shifts }) => (
              <section key={day} className="space-y-2">
                <h2 className="type-label text-muted">{formatDate(day)}</h2>
                {shifts.length === 0 ? (
                  <p className="type-small text-muted">{t("console.workforce.rota.noShifts")}</p>
                ) : (
                  <ul className="divide-y divide-separator rounded-surface border border-separator bg-surface">
                    {shifts.map((s) => (
                      <ShiftRow key={s.id} names={names} shift={s} venues={venues.names} />
                    ))}
                  </ul>
                )}
              </section>
            ))}
          </div>
        </PageState>
      </div>
    </PageShell>
  );
}

function ShiftRow({
  shift: s,
  names,
  venues,
}: {
  shift: WorkforceShift;
  names: ReadonlyMap<string, string>;
  venues: ReadonlyMap<string, string>;
}) {
  const t = useT();
  const people = s.assignments
    .filter((a) => a.status !== "released")
    .map((a) => (a.staffId ? (names.get(a.staffId) ?? t("console.workforce.someone")) : null))
    .filter((n): n is string => n !== null);
  const status =
    s.status === "cancelled"
      ? { color: "danger" as const, label: t("console.workforce.rota.status.cancelled") }
      : s.status === "open"
        ? { color: "warning" as const, label: t("console.workforce.rota.status.open") }
        : { color: "success" as const, label: t("console.workforce.rota.status.assigned") };
  return (
    <li className="flex flex-wrap items-start justify-between gap-3 px-3 py-3">
      <div className="min-w-0 space-y-0.5">
        <p className="type-body">
          <span className="type-data">{formatTimeRange(s.startsAt, s.endsAt)}</span> · {s.role}
        </p>
        <p className="type-small text-muted">
          {[
            venues.get(s.venueId),
            people.length ? people.join(", ") : t("console.workforce.rota.nobody"),
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
      </div>
      <div className="flex items-center gap-2">
        {s.publishedAt ? null : (
          <Chip className="rounded-control" size="sm" variant="tertiary">
            <Chip.Label>{t("console.workforce.rota.draft")}</Chip.Label>
          </Chip>
        )}
        <Chip color={status.color} size="sm" variant="soft">
          <Chip.Label>{status.label}</Chip.Label>
        </Chip>
      </div>
    </li>
  );
}
