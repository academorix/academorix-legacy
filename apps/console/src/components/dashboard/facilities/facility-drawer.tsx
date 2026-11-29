import { useT } from "@/components/i18n/i18n";
import type { FacilityView } from "@academorix/api";
import {
  useAddFacilityBlock,
  useFlag,
  useRemoveFacilityBlock,
  useSubdivideFacility,
  useUpdateFacility,
} from "@academorix/api/react";
import {
  copyDayHours,
  DEFAULT_OPENING_HOURS,
  DEFAULT_PUBLIC_RULES,
  describePeak,
  FACILITY_KIND_LABEL,
  SUBDIVISION_KIND,
  suggestSubdivisionNames,
  validateOpeningHours,
  validatePricing,
  WEEKDAY_LABEL,
  WEEKDAYS,
  minorUnitsText,
  parseMinorUnits,
  WEEKDAY_SET,
  type DayOfWeek,
  type FacilityBlockKind,
  type FacilityKind,
  type FacilityPricing,
  type OpeningInterval,
  type PublicBookingRules,
  type WeeklyHours,
} from "@academorix/domain";
import { Button, Checkbox, FieldError, Input, Label, Switch, TextField } from "@heroui/react";
import { useEffect, useState, type ReactNode } from "react";

import { HistoryTab } from "../audit";
import { errorMessage } from "../crud";
import { DrawerSection, OverlayForm, ResourceDrawer, useOverlayLayer } from "../drawer";
import { ClockField } from "@/components/platform/clock-field";
import { notify } from "@/components/platform/notify";
import { useFieldErrors } from "@/components/platform/use-field-errors";
import { useAcademyDefaults } from "@/hooks/use-academy-defaults";
import { BlockPill, formatSlot, minor, wallToIso } from "./kit";
import { Notice } from "@/components/platform";

/*
 * One facility: details, opening hours, pricing, public booking, blackouts / maintenance,
 * sub-divisions. Every section saves on its own (optimistic lock on the profile version);
 * a null hours / price inherits from the parent (a half pitch from its pitch, a pitch from
 * the venue).
 */

function Toggle({
  isSelected,
  onChange,
  children,
  isDisabled,
}: {
  isSelected: boolean;
  onChange: (on: boolean) => void;
  children: ReactNode;
  isDisabled?: boolean;
}) {
  return (
    <Switch isDisabled={isDisabled} isSelected={isSelected} onChange={onChange}>
      <Switch.Content className="type-small">
        <Switch.Control>
          <Switch.Thumb />
        </Switch.Control>
        {children}
      </Switch.Content>
    </Switch>
  );
}

function Text({
  label,
  value,
  onChange,
  type = "text",
  className,
  placeholder,
  error,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  type?: string;
  className?: string;
  placeholder?: string;
  error?: string;
}) {
  return (
    <TextField
      className={className ?? "w-full"}
      type={type}
      value={value}
      onChange={onChange}
      isInvalid={!!error}
    >
      <Label>{label}</Label>
      <Input className="w-full" placeholder={placeholder} />
      {error && <FieldError className="col-span-full">{error}</FieldError>}
    </TextField>
  );
}

export function DayChips({
  value,
  onChange,
}: {
  value: readonly DayOfWeek[];
  onChange: (v: DayOfWeek[]) => void;
}) {
  const t = useT();
  return (
    <div
      aria-label={t("console.facilities.facilityDrawer.days")}
      className="flex flex-wrap gap-1.5"
      role="group"
    >
      {WEEKDAYS.map((d) => {
        const on = value.includes(d);
        return (
          <Button
            key={d}
            aria-pressed={on}
            size="sm"
            variant={on ? "primary" : "secondary"}
            onPress={() => onChange(on ? value.filter((x) => x !== d) : [...value, d].sort())}
          >
            {WEEKDAY_LABEL[d]}
          </Button>
        );
      })}
    </div>
  );
}

export function FacilityDrawer({
  facility: f,
  canManage,
}: {
  facility: FacilityView;
  canManage: boolean;
  /** Kept for the host; a successful save closes through the layer (no discard prompt). */
  onClose: () => void;
}) {
  const t = useT();
  const update = useUpdateFacility();
  const academy = useAcademyDefaults();
  const layer = useOverlayLayer();
  const r = f.resource;
  const isRoot = r.parentId === null;
  const currency = f.pricing?.currency ?? f.profile.pricing?.currency ?? academy.currency;

  // details
  const [name, setName] = useState(r.name);
  const [capacity, setCapacity] = useState(r.capacity === null ? "" : String(r.capacity));
  const [notes, setNotes] = useState(f.profile.notes ?? "");

  // hours (one interval per day in the editor; empty = closed)
  const ownHours = f.profile.openingHours;
  const [inheritHours, setInheritHours] = useState(!isRoot && ownHours === null);
  const [hours, setHours] = useState<(OpeningInterval | null)[]>(
    WEEKDAYS.map((d) => (ownHours ?? f.hours ?? DEFAULT_OPENING_HOURS)[d]?.[0] ?? null),
  );

  // pricing
  const ownPricing = f.profile.pricing;
  const basePricing: FacilityPricing = ownPricing ??
    f.pricing ?? { currency, hourlyMinor: 0, peakHourlyMinor: null, peak: [] };
  const [inheritPricing, setInheritPricing] = useState(ownPricing === null && f.pricing !== null);
  const [hourly, setHourly] = useState(minorUnitsText(basePricing.hourlyMinor, currency));
  const [peakOn, setPeakOn] = useState(basePricing.peakHourlyMinor !== null);
  const [peakRate, setPeakRate] = useState(
    minorUnitsText(basePricing.peakHourlyMinor ?? basePricing.hourlyMinor, currency),
  );
  const [peakDays, setPeakDays] = useState<DayOfWeek[]>([
    ...(basePricing.peak[0]?.weekdays ?? [0, 1, 2, 3, 4]),
  ]);
  const [peakFrom, setPeakFrom] = useState(basePricing.peak[0]?.from ?? "17:00");
  const [peakTo, setPeakTo] = useState(basePricing.peak[0]?.to ?? "21:00");
  // Row 2.34: a refundable deposit taken with a hire (once for a recurring hire).
  const [deposit, setDeposit] = useState(minorUnitsText(basePricing.depositMinor ?? 0, currency));
  const depositsOn = useFlag("facilities.hireDeposits");

  // public booking
  const [pub, setPub] = useState<PublicBookingRules>(
    f.profile.publicBooking ?? DEFAULT_PUBLIC_RULES,
  );

  const [problem, setProblem] = useState<string | null>(null);
  const fe = useFieldErrors(["name", "capacity", "notes", "hours", "pricing.hourlyMinor"]);

  // Unsaved edits (here or in the block / divide sub-forms): closing asks first.
  const snapshot = JSON.stringify({
    name,
    capacity,
    notes,
    inheritHours,
    hours,
    inheritPricing,
    hourly,
    peakOn,
    peakRate,
    peakDays,
    peakFrom,
    peakTo,
    deposit,
    pub,
  });
  const [initialSnapshot] = useState(snapshot);
  const [blocksDirty, setBlocksDirty] = useState(false);
  const [subdivideDirty, setSubdivideDirty] = useState(false);
  const detailsDirty = canManage && snapshot !== initialSnapshot;
  const isDirty = detailsDirty || blocksDirty || subdivideDirty;

  const buildHours = (): WeeklyHours | null =>
    inheritHours ? null : hours.map((i) => (i ? [i] : []));
  // The typed amount in the currency's own decimals, integer arithmetic only (FS-4); NaN when it
  // is not an amount, as the checks below expect.
  const minorAmount = (text: string) => parseMinorUnits(text, currency) ?? NaN;
  const buildPricing = (): FacilityPricing | null =>
    inheritPricing
      ? null
      : {
          currency,
          hourlyMinor: minorAmount(hourly),
          peakHourlyMinor: peakOn ? minorAmount(peakRate) : null,
          peak: peakOn ? [{ weekdays: peakDays, from: peakFrom, to: peakTo }] : [],
          depositMinor: minorAmount(deposit),
        };

  const save = async () => {
    const h = buildHours();
    const p = buildPricing();
    const issue = (h && validateOpeningHours(h)) || (p && validatePricing(p)) || null;
    setProblem(issue);
    if (issue) return;
    try {
      await update.mutateAsync({
        resourceId: r.id,
        version: f.profile.version,
        name,
        capacity: capacity.trim() ? Number(capacity) : null,
        notes,
        openingHours: h,
        pricing: p,
        publicBooking: pub,
      });
      notify.success(t("console.facilities.facilityDrawer.saved", { name }));
      layer.forceClose();
    } catch (e) {
      const rest = fe.capture(e);
      if (rest.length) setProblem(rest.join("; "));
    }
  };

  /** Monday's hours (closed included) onto `to`; the form keeps one interval per day. */
  const copyMonday = (to: readonly DayOfWeek[]) =>
    setHours((h) =>
      copyDayHours(h.map((i) => (i ? [i] : [])) as WeeklyHours, 1, to).map((d) => d[0] ?? null),
    );

  return (
    <ResourceDrawer
      meta={
        <span className="type-small text-muted">
          {FACILITY_KIND_LABEL[r.kind as FacilityKind]} · {f.branchName}
        </span>
      }
      primary={
        canManage
          ? {
              label: t("console.athletes.rosters.save"),
              onPress: () => void save(),
              isPending: update.isPending,
            }
          : undefined
      }
      subtitle={f.label}
      title={r.name}
    >
      <OverlayForm
        className="grid gap-6"
        id={`facility-${r.id}`}
        isDirty={isDirty}
        onSubmit={() => {
          // Enter saves the space — not while a block or division is half entered.
          if (canManage && !blocksDirty && !subdivideDirty) void save();
        }}
      >
        {problem ? (
          <Notice kind="danger" role="alert">
            {problem}
          </Notice>
        ) : null}

        <DrawerSection title={t("console.goals.fact.description")}>
          <div className="grid gap-3 sm:grid-cols-2">
            <Text
              label={t("console.onb.staff.name")}
              value={name}
              onChange={(v) => {
                setName(v);
                fe.clear("name");
              }}
              error={fe.errorOf("name")}
            />
            <Text
              label={t("console.facilities.facilityDrawer.capacityPeople")}
              type="number"
              value={capacity}
              onChange={(v) => {
                setCapacity(v);
                fe.clear("capacity");
              }}
              error={fe.errorOf("capacity")}
            />
            <Text
              className="w-full sm:col-span-2"
              label={t("console.care.safety.safeguarding.notes")}
              value={notes}
              onChange={(v) => {
                setNotes(v);
                fe.clear("notes");
              }}
              error={fe.errorOf("notes")}
            />
          </div>
        </DrawerSection>

        <DrawerSection title={t("console.facilities.facilityDrawer.openingHours")}>
          {!isRoot ? (
            <Toggle isDisabled={!canManage} isSelected={inheritHours} onChange={setInheritHours}>
              {t(
                f.hoursFrom && f.hoursFrom !== r.id
                  ? "console.facilities.facilityDrawer.sameAsParent"
                  : "console.facilities.facilityDrawer.sameAsVenue",
              )}
            </Toggle>
          ) : null}
          {!inheritHours && canManage ? (
            <div className="mt-3 flex flex-wrap gap-2">
              <Button size="sm" variant="secondary" onPress={() => copyMonday(WEEKDAY_SET)}>
                {t("console.facilities.facilityDrawer.applyMondayToWeekdays")}
              </Button>
              <Button size="sm" variant="secondary" onPress={() => copyMonday(WEEKDAYS)}>
                {t("console.facilities.facilityDrawer.applyMondayToAll")}
              </Button>
            </div>
          ) : null}
          <div className="mt-3 grid gap-2">
            {WEEKDAYS.map((d) => {
              const i = inheritHours ? (f.hours[d]?.[0] ?? null) : hours[d];
              return (
                <div key={d} className="grid grid-cols-[3rem_1fr_1fr_auto] items-end gap-2">
                  <span className="type-small pb-2 font-semibold">{WEEKDAY_LABEL[d]}</span>
                  {i ? (
                    <>
                      <ClockField
                        hideLabel
                        isDisabled={inheritHours || !canManage}
                        isInvalid={!!fe.errorOf("hours")}
                        label={t("console.facilities.facilityDrawer.opens", {
                          day: WEEKDAY_LABEL[d],
                        })}
                        value={i.open}
                        onChange={(v) => {
                          setHours((h) => h.map((x, k) => (k === d && x ? { ...x, open: v } : x)));
                          fe.clear("hours");
                        }}
                      />
                      <ClockField
                        hideLabel
                        isDisabled={inheritHours || !canManage}
                        isInvalid={!!fe.errorOf("hours")}
                        label={t("console.facilities.facilityDrawer.closes", {
                          day: WEEKDAY_LABEL[d],
                        })}
                        value={i.close === "24:00" ? "23:59" : i.close}
                        onChange={(v) => {
                          setHours((h) =>
                            h.map((x, k) =>
                              k === d && x ? { ...x, close: v === "23:59" ? "24:00" : v } : x,
                            ),
                          );
                          fe.clear("hours");
                        }}
                      />
                    </>
                  ) : (
                    <span className="type-small col-span-2 pb-2 text-muted">
                      {t("console.care.safety.emergency.closed")}
                    </span>
                  )}
                  <Button
                    aria-label={
                      i
                        ? t("console.facilities.facilityDrawer.closeDay")
                        : t("console.facilities.facilityDrawer.openDay")
                    }
                    isDisabled={inheritHours || !canManage}
                    size="sm"
                    variant="ghost"
                    onPress={() =>
                      setHours((h) =>
                        h.map((x, k) =>
                          k === d ? (x ? null : { open: "06:00", close: "22:00" }) : x,
                        ),
                      )
                    }
                  >
                    {i
                      ? t("console.facilities.facilityDrawer.closeDay")
                      : t("console.facilities.facilityDrawer.openDay")}
                  </Button>
                </div>
              );
            })}
          </div>
        </DrawerSection>

        <DrawerSection title={t("console.facilities.facilityDrawer.hirePricing")}>
          {!isRoot ? (
            <Toggle
              isDisabled={!canManage}
              isSelected={inheritPricing}
              onChange={setInheritPricing}
            >
              {t("console.facilities.facilityDrawer.samePriceAsTheParent")}
            </Toggle>
          ) : null}
          {inheritPricing && f.pricing ? (
            <p className="type-small mt-2 text-muted">
              {minor(f.pricing.hourlyMinor, f.pricing.currency)} / hour
              {f.pricing.peakHourlyMinor !== null
                ? ` · peak ${minor(f.pricing.peakHourlyMinor, f.pricing.currency)} (${f.pricing.peak.map(describePeak).join("; ")})`
                : ""}
              {f.pricing.depositMinor
                ? ` · ${t("console.facilities.hires.depositOf", { amount: minor(f.pricing.depositMinor, f.pricing.currency) })}`
                : ""}
            </p>
          ) : (
            <div className="mt-3 grid gap-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <Text
                  label={t("console.facilities.facilityDrawer.perHour", { currency })}
                  type="number"
                  value={hourly}
                  onChange={(v) => {
                    setHourly(v);
                    fe.clear("pricing.hourlyMinor");
                  }}
                  error={fe.errorOf("pricing.hourlyMinor")}
                />
                <Toggle isDisabled={!canManage} isSelected={peakOn} onChange={setPeakOn}>
                  {t("console.facilities.facilityDrawer.peakPricing")}
                </Toggle>
                {depositsOn ? (
                  <>
                    <Text
                      label={t("console.facilities.hires.depositField", { currency })}
                      type="number"
                      value={deposit}
                      onChange={setDeposit}
                    />
                    <p className="type-small self-end text-muted">
                      {t("console.facilities.hires.depositFieldHint")}
                    </p>
                  </>
                ) : null}
              </div>
              {peakOn ? (
                <div className="grid gap-3 rounded-surface border border-separator p-3">
                  <Text
                    label={t("console.facilities.facilityDrawer.peakPerHour", { currency })}
                    type="number"
                    value={peakRate}
                    onChange={setPeakRate}
                  />
                  <DayChips value={peakDays} onChange={setPeakDays} />
                  <div className="grid grid-cols-2 gap-3">
                    <ClockField
                      label={t("console.facilities.facilityDrawer.peakFrom")}
                      value={peakFrom}
                      onChange={setPeakFrom}
                    />
                    <ClockField
                      label={t("console.facilities.facilityDrawer.peakUntil")}
                      value={peakTo}
                      onChange={setPeakTo}
                    />
                  </div>
                </div>
              ) : null}
            </div>
          )}
        </DrawerSection>

        <DrawerSection title={t("console.facilities.facilityDrawer.publicBookingInTheApp")}>
          <Toggle
            isDisabled={!canManage}
            isSelected={pub.enabled}
            onChange={(enabled) => setPub((p) => ({ ...p, enabled }))}
          >
            {t("console.facilities.facilityDrawer.familiesCanBookThisSpace")}
          </Toggle>
          {pub.enabled ? (
            <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
              {(
                [
                  ["slotMinutes", t("console.facilities.facilityDrawer.slotMinutes")],
                  ["minMinutes", t("console.facilities.facilityDrawer.minMinutes")],
                  ["maxMinutes", t("console.facilities.facilityDrawer.maxMinutes")],
                  ["horizonDays", t("console.facilities.facilityDrawer.horizonDays")],
                  ["cancelHours", t("console.facilities.facilityDrawer.cancelHours")],
                ] as const
              ).map(([k, label]) => (
                <Text
                  key={k}
                  label={label}
                  type="number"
                  value={String(pub[k])}
                  onChange={(v) => setPub((p) => ({ ...p, [k]: Number(v) }))}
                />
              ))}
            </div>
          ) : null}
        </DrawerSection>

        <BlocksSection canManage={canManage} facility={f} onDirtyChange={setBlocksDirty} />
        {canManage && SUBDIVISION_KIND[r.kind as FacilityKind] ? (
          <SubdivideSection facility={f} onDirtyChange={setSubdivideDirty} />
        ) : null}

        <DrawerSection title={t("console.athletes.profile.tab.history")}>
          <HistoryTab id={r.id} limit={10} targetType="facility" />
        </DrawerSection>
      </OverlayForm>
    </ResourceDrawer>
  );
}

// --- blackouts + maintenance ------------------------------------------------------------------

function BlocksSection({
  facility: f,
  canManage,
  onDirtyChange,
}: {
  facility: FacilityView;
  canManage: boolean;
  onDirtyChange: (dirty: boolean) => void;
}) {
  const t = useT();
  const add = useAddFacilityBlock();
  const remove = useRemoveFacilityBlock();
  const tz = f.timeZone;
  const [kind, setKind] = useState<FacilityBlockKind>("maintenance");
  const [reason, setReason] = useState("");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [clashes, setClashes] = useState<{ bookings: number; sessions: number } | null>(null);
  const [cancelBookings, setCancelBookings] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fe = useFieldErrors(["reason", "startsAt", "endsAt"]);

  // A half-entered block counts as unsaved (the kind alone is just a choice).
  const isDirty = canManage && (reason.trim() !== "" || start !== "" || end !== "");
  useEffect(() => onDirtyChange(isDirty), [isDirty, onDirtyChange]);
  useEffect(() => () => onDirtyChange(false), [onDirtyChange]);

  const input = () => ({
    resourceId: f.resource.id,
    kind,
    reason,
    start:
      kind === "blackout" ? wallToIso(`${start.slice(0, 10)}T00:00`, tz) : wallToIso(start, tz),
    end:
      kind === "blackout"
        ? new Date(
            Date.parse(wallToIso(`${end.slice(0, 10)}T00:00`, tz)) + 86_400_000,
          ).toISOString()
        : wallToIso(end, tz),
  });

  const check = async () => {
    setError(null);
    if (!start || !end) return setError(t("console.facilities.facilityDrawer.chooseWhen"));
    try {
      const r = await add.mutateAsync({ ...input(), dryRun: true });
      setClashes({ bookings: r.clashingBookings.length, sessions: r.clashingSessions.length });
    } catch (e) {
      const rest = fe.capture(e);
      if (rest.length) setError(rest.join("; "));
    }
  };
  const commit = async () => {
    try {
      await add.mutateAsync({ ...input(), cancelClashingBookings: cancelBookings });
      notify.success(
        kind === "maintenance"
          ? t("console.facilities.facilityDrawer.maintenanceAdded")
          : t("console.facilities.facilityDrawer.blackoutAdded"),
      );
      setReason("");
      setStart("");
      setEnd("");
      setClashes(null);
      setCancelBookings(false);
    } catch (e) {
      const rest = fe.capture(e);
      if (rest.length) setError(rest.join("; "));
    }
  };

  return (
    <DrawerSection title={t("console.facilities.facilityDrawer.blackoutsMaintenance")}>
      {f.blocks.length ? (
        <ul className="grid gap-2">
          {f.blocks.map((b) => (
            <li
              key={b.id}
              className="flex items-center gap-2 rounded-surface border border-separator px-3 py-2"
            >
              <BlockPill kind={b.kind} />
              <div className="min-w-0 flex-1">
                <p className="type-small truncate font-semibold">{b.reason}</p>
                <p className="type-small text-muted">
                  {formatSlot(b.start, b.end, tz)}
                  {b.resourceId !== f.resource.id ? " · on a linked space" : ""}
                </p>
              </div>
              {canManage && b.resourceId === f.resource.id ? (
                <Button
                  isPending={remove.isPending}
                  size="sm"
                  variant="ghost"
                  onPress={() =>
                    void remove.mutateAsync({ blockId: b.id }).then(
                      () => notify.success(t("console.facilities.facilityDrawer.reopened")),
                      (e: unknown) =>
                        notify.danger(t("console.facilities.facilityDrawer.couldntRemove"), {
                          description: errorMessage(e),
                        }),
                    )
                  }
                >
                  {t("console.development.pathways.remove")}
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="type-small text-muted">
          {t("console.facilities.facilityDrawer.nothingPlanned")}
        </p>
      )}
      {canManage ? (
        <div className="mt-3 grid gap-3 rounded-surface border border-separator p-3">
          <div className="flex gap-2" role="group" aria-label={t("console.athletes.transfer.kind")}>
            {(["maintenance", "blackout"] as const).map((k) => (
              <Button
                key={k}
                aria-pressed={kind === k}
                size="sm"
                variant={kind === k ? "primary" : "secondary"}
                onPress={() => setKind(k)}
              >
                {k === "maintenance"
                  ? t("console.facilities.facilityDrawer.maintenanceWindow")
                  : t("console.facilities.facilityDrawer.blackoutDates")}
              </Button>
            ))}
          </div>
          <Text
            label={t("console.facilities.facilityDrawer.reasonStaffAndHirersSee")}
            value={reason}
            onChange={(v) => {
              setReason(v);
              fe.clear("reason");
            }}
            error={fe.errorOf("reason")}
          />
          <div className="grid gap-3 sm:grid-cols-2">
            <Text
              label={
                kind === "blackout"
                  ? t("console.facilities.facilityDrawer.firstDay")
                  : t("console.facilities.facilityDrawer.starts")
              }
              type={kind === "blackout" ? "date" : "datetime-local"}
              value={kind === "blackout" ? start.slice(0, 10) : start}
              onChange={(v) => {
                setStart(v);
                fe.clear("startsAt");
              }}
              error={fe.errorOf("startsAt")}
            />
            <Text
              label={
                kind === "blackout"
                  ? t("console.facilities.facilityDrawer.lastDay")
                  : t("console.facilities.facilityDrawer.ends")
              }
              type={kind === "blackout" ? "date" : "datetime-local"}
              value={kind === "blackout" ? end.slice(0, 10) : end}
              onChange={(v) => {
                setEnd(v);
                fe.clear("endsAt");
              }}
              error={fe.errorOf("endsAt")}
            />
          </div>
          {clashes ? (
            <div className="type-small grid gap-2">
              <p>
                {clashes.bookings || clashes.sessions
                  ? t("console.facilities.facilityDrawer.clashes", {
                      bookings: t("console.facilities.facilityDrawer.bookingCount", {
                        count: clashes.bookings,
                      }),
                      sessions: t("console.facilities.facilityDrawer.sessionCount", {
                        count: clashes.sessions,
                      }),
                    })
                  : t("console.facilities.facilityDrawer.noClash")}
              </p>
              {clashes.bookings ? (
                <Checkbox isSelected={cancelBookings} onChange={setCancelBookings}>
                  <Checkbox.Content>
                    <Checkbox.Control>
                      <Checkbox.Indicator />
                    </Checkbox.Control>
                    <span>{t("console.facilities.facilityDrawer.cancelClashing")}</span>
                  </Checkbox.Content>
                </Checkbox>
              ) : null}
            </div>
          ) : null}
          {error ? (
            <p className="type-small text-danger" role="alert">
              {error}
            </p>
          ) : null}
          <div className="flex gap-2">
            <Button
              size="sm"
              variant="secondary"
              isPending={add.isPending && !clashes}
              onPress={() => void check()}
            >
              {t("console.facilities.facilityDrawer.checkClashes")}
            </Button>
            <Button
              isDisabled={!clashes || (clashes.bookings > 0 && !cancelBookings)}
              isPending={add.isPending && !!clashes}
              size="sm"
              onPress={() => void commit()}
            >
              {t("console.care.safety.credentials.add")}
            </Button>
          </div>
        </div>
      ) : null}
    </DrawerSection>
  );
}

// --- sub-divisions -----------------------------------------------------------------------------

function SubdivideSection({
  facility: f,
  onDirtyChange,
}: {
  facility: FacilityView;
  onDirtyChange: (dirty: boolean) => void;
}) {
  const t = useT();
  const split = useSubdivideFacility();
  const kind = SUBDIVISION_KIND[f.resource.kind as FacilityKind]!;
  const [count, setCount] = useState(2);
  const [names, setNames] = useState(
    suggestSubdivisionNames(f.resource.kind as FacilityKind, 2).join(", "),
  );
  const [error, setError] = useState<string | null>(null);
  // Clean = the suggested plan, or the plan just divided.
  const [baseline, setBaseline] = useState({ count, names });
  const isDirty = count !== baseline.count || names !== baseline.names;
  useEffect(() => onDirtyChange(isDirty), [isDirty, onDirtyChange]);
  useEffect(() => () => onDirtyChange(false), [onDirtyChange]);
  return (
    <DrawerSection title={t("console.facilities.facilityDrawer.divideIntoParts")}>
      <p className="type-small mb-3 text-muted">
        {f.childIds.length
          ? t("console.facilities.facilityDrawer.alreadyHasParts", { count: f.childIds.length })
          : t("console.facilities.facilityDrawer.wholeBlocksParts")}
      </p>
      <div className="grid gap-3 sm:grid-cols-[8rem_1fr]">
        <Text
          label={t("console.facilities.facilityDrawer.parts")}
          type="number"
          value={String(count)}
          onChange={(v) => {
            const n = Math.max(2, Math.min(12, Number(v) || 2));
            setCount(n);
            setNames(suggestSubdivisionNames(f.resource.kind as FacilityKind, n).join(", "));
          }}
        />
        <Text
          label={t("console.facilities.facilityDrawer.namesCommaSeparated")}
          value={names}
          onChange={setNames}
        />
      </div>
      {error ? (
        <p className="type-small mt-2 text-danger" role="alert">
          {error}
        </p>
      ) : null}
      <Button
        className="mt-3"
        isPending={split.isPending}
        size="sm"
        variant="secondary"
        onPress={() =>
          void split
            .mutateAsync({
              resourceId: f.resource.id,
              plan: {
                kind,
                names: names
                  .split(",")
                  .map((n) => n.trim())
                  .filter(Boolean),
                capacityEach: null,
              },
            })
            .then(
              (parts) => {
                setError(null);
                setBaseline({ count, names });
                notify.success(
                  t("console.facilities.facilityDrawer.divided", {
                    name: f.resource.name,
                    count: parts.length,
                  }),
                );
              },
              (e: unknown) => setError(errorMessage(e)),
            )
        }
      >
        {t("console.facilities.facilityDrawer.divide")}
      </Button>
    </DrawerSection>
  );
}
