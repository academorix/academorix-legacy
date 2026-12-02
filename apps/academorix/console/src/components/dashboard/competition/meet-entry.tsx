import type { FixtureDetail, TeamTestBoard } from "@academorix/api";
import { formatSwimTime } from "@academorix/domain";
import { ArrowDown, ArrowUp, Minus } from "@gravity-ui/icons";
import { FieldError, Input, Switch, TextField } from "@heroui/react";

import { useT } from "@/components/i18n/i18n";
import { DrawerSection } from "../drawer";
import { againstSeed, DQ, pacePer25, readSwim, seedFor, swimKey } from "./meet-model";
import { TruncatedName } from "./fixtures-kit";
import { EventPlacings } from "./meet-programme";

type GalaEvent = FixtureDetail["galaEvents"][number];

/** One swimmer in one event: time box, an explicit DQ / DNF switch, pace and the seed to beat. */
function SwimRow({
  name,
  event,
  value,
  seed,
  disabled,
  onChange,
}: {
  name: string;
  event: GalaEvent;
  value: string;
  /** Last test time for this event, seconds; null when unknown. */
  seed: number | null;
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  const t = useT();
  const read = readSwim(value);
  const dq = read.kind === "dq";
  const pace = read.kind === "time" ? pacePer25(event.key, read.seconds) : null;
  const vs = read.kind === "time" ? againstSeed(seed, read.seconds) : null;
  const delta = vs ? formatSwimTime(Math.abs(vs.seconds)) : "";
  return (
    <li className="space-y-1">
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
        <div className="min-w-0 flex-1 basis-36 pt-2.5">
          <TruncatedName className="type-small font-medium" name={name} />
          {seed !== null ? (
            <p className="type-caption text-muted tabular-nums">
              {t("console.rest.competition.meet.lastTest", { time: formatSwimTime(seed) })}
            </p>
          ) : null}
        </div>
        <TextField
          aria-label={t("console.rest.competition.swimTime", { name, event: event.label })}
          isDisabled={disabled || dq}
          isInvalid={read.kind === "invalid"}
          value={dq ? "" : value}
          onChange={onChange}
        >
          <Input
            className="w-24 tabular-nums"
            inputMode="decimal"
            placeholder={t("console.rest.competition.timePlaceholder")}
          />
          {read.kind === "invalid" ? (
            <FieldError>{t("console.rest.competition.meet.invalidTime")}</FieldError>
          ) : null}
        </TextField>
        <div className="flex h-10 items-center">
          <Switch
            aria-label={t("console.rest.competition.meet.dqLabel", { name, event: event.label })}
            isDisabled={disabled}
            isSelected={dq}
            onChange={(on) => onChange(on ? DQ : "")}
          >
            <Switch.Content className="type-small">
              <Switch.Control>
                <Switch.Thumb />
              </Switch.Control>
              {t("console.rest.competition.meet.dq")}
            </Switch.Content>
          </Switch>
        </div>
      </div>
      {pace !== null || vs ? (
        <p className="type-caption flex flex-wrap items-center gap-x-3 text-muted tabular-nums">
          {pace !== null ? (
            <span>{t("console.rest.competition.meet.pace", { time: formatSwimTime(pace) })}</span>
          ) : null}
          {vs ? (
            <span className="inline-flex items-center gap-1">
              {vs.seconds > 0 ? (
                <ArrowDown aria-hidden className="size-3" />
              ) : vs.seconds < 0 ? (
                <ArrowUp aria-hidden className="size-3" />
              ) : (
                <Minus aria-hidden className="size-3" />
              )}
              {vs.seconds > 0
                ? t("console.rest.competition.meet.faster", { delta })
                : vs.seconds < 0
                  ? t("console.rest.competition.meet.slower", { delta })
                  : t("console.rest.competition.meet.level")}
            </span>
          ) : null}
        </p>
      ) : null}
    </li>
  );
}

/**
 * Gala result entry: per event, the placings so far and a row per rostered swimmer. The typed
 * state is `swims` (`event:athlete` → what was typed; "DQ" = no time), kept by the drawer so its
 * unsaved-changes guard sees it. `board` (the team's last tests) only adds the seed hint.
 */
export function GalaEntry({
  f,
  swims,
  onChange,
  disabled,
  board,
}: {
  f: FixtureDetail;
  swims: Record<string, string>;
  onChange: (v: Record<string, string>) => void;
  disabled: boolean;
  board?: TeamTestBoard;
}) {
  const t = useT();
  return (
    <div className="space-y-5">
      {f.galaEvents.map((ev) => {
        const placings = f.swims.filter((s) => s.eventKey === ev.key);
        return (
          <DrawerSection key={ev.key} title={ev.label}>
            {placings.length ? (
              <EventPlacings
                caption={t("console.rest.competition.meet.placingsOf", { event: ev.label })}
                placings={placings}
              />
            ) : null}
            <ul className="space-y-2">
              {f.roster.map((r) => {
                const k = swimKey(ev.key, r.athleteId);
                return (
                  <SwimRow
                    key={r.athleteId}
                    disabled={disabled}
                    event={ev}
                    name={r.name}
                    seed={seedFor(board, r.athleteId, ev.key)}
                    value={swims[k] ?? ""}
                    onChange={(v) => onChange({ ...swims, [k]: v })}
                  />
                );
              })}
            </ul>
          </DrawerSection>
        );
      })}
    </div>
  );
}
