import { ClockField, DayField, notify } from "@/components/platform";
import type { FixtureDetail } from "@academorix/api";
import { useRescheduleFixture } from "@academorix/api/react";
import { utcToLocal, zonedWallToUtc } from "@academorix/domain";
import { Calendar } from "@gravity-ui/icons";
import { Button, Description, Input, Label, TextField } from "@heroui/react";
import { useState } from "react";

import { useT } from "@/components/i18n/i18n";
import { DrawerSection } from "../drawer";
import { deviceZone, getAcademyZone } from "../datetime";

/** Only a manager (the server's `canManage`) moves a fixture that has not been played. */
export const canReschedule = (f: Pick<FixtureDetail, "canManage" | "status">) =>
  f.canManage && (f.status === "scheduled" || f.status === "postponed");

/**
 * Fixture drawer → move the fixture: a new start (in the academy's time) and venue. The match
 * event on the schedule moves with it (the server does that); a clash or a past time comes back
 * as the server's own message.
 */
export function RescheduleFixture({ f }: { f: FixtureDetail }) {
  const t = useT();
  const reschedule = useRescheduleFixture();
  const zone = getAcademyZone() ?? deviceZone();
  const initial = utcToLocal(f.startsAt, zone);
  // Day and clock are kept apart (clearing one never clears the other); the wall time
  // "YYYY-MM-DDTHH:MM" they make is what `zonedWallToUtc` reads.
  const [day, setDay] = useState(initial.slice(0, 10));
  const [clock, setClock] = useState(initial.slice(11, 16));
  const when = day && clock ? `${day}T${clock}` : "";
  const [venue, setVenue] = useState(f.venue);
  const changed = when !== initial || venue.trim() !== f.venue;

  const submit = async () => {
    try {
      await reschedule.mutateAsync({
        fixtureId: f.id,
        startsAt: zonedWallToUtc(when, zone).toISOString(),
        venue: venue.trim() || undefined,
      });
      notify.success(t("console.rest.competition.reschedule.done"));
    } catch (e) {
      notify.apiError(e);
    }
  };

  return (
    <DrawerSection title={t("console.rest.competition.reschedule.title")}>
      <form
        className="grid items-end gap-3 sm:grid-cols-[auto_auto_1fr_auto]"
        onSubmit={(ev) => {
          ev.preventDefault();
          if (when && changed) void submit();
        }}
      >
        <DayField
          className="w-full sm:w-44"
          isRequired
          label={t("console.rest.competition.reschedule.startsAt")}
          value={day}
          onChange={setDay}
        />
        <ClockField
          className="w-full sm:w-32"
          isRequired
          label={t("console.rest.competition.reschedule.startsAtTime")}
          value={clock}
          onChange={setClock}
        />
        <TextField value={venue} onChange={setVenue}>
          <Label>{t("console.rest.competition.col.venue")}</Label>
          <Input />
        </TextField>
        <Button
          isDisabled={!when || !changed}
          isPending={reschedule.isPending}
          type="submit"
          variant="secondary"
        >
          <Calendar aria-hidden className="size-4" />
          {t("console.rest.competition.reschedule.move")}
        </Button>
        <Description className="sm:col-span-4">
          {t("console.rest.competition.reschedule.inZone", { zone })}{" "}
          {t("console.rest.competition.reschedule.reaches", { count: f.roster.length })}
        </Description>
      </form>
    </DrawerSection>
  );
}
