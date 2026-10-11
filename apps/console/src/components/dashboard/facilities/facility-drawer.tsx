import type { FacilityView } from "@academorix/api";
import {
  useAddFacilityBlock,
  useRemoveFacilityBlock,
  useSubdivideFacility,
  useUpdateFacility,
} from "@academorix/api/react";
import {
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
  type DayOfWeek,
  type FacilityBlockKind,
  type FacilityKind,
  type FacilityPricing,
  type OpeningInterval,
  type PublicBookingRules,
  type WeeklyHours,
} from "@academorix/domain";
import { Button, Checkbox, Input, Label, Switch, TextField } from "@heroui/react";
import { useEffect, useState, type ReactNode } from "react";

import { errorMessage } from "../crud";
import { DrawerSection, OverlayForm, ResourceDrawer, useOverlayLayer } from "../drawer";
import { notify } from "@/components/platform/notify";
import { useAcademyDefaults } from "@/lib/use-academy-defaults";
import { BlockPill, formatSlot, minor, wallToIso } from "./kit";

/*
 * One facility: details, opening hours, pricing, public booking, blackouts / maintenance,
 * sub-divisions. Every section saves on its own (optimistic lock on the profile version);
 * a null hours / price inherits from the parent (a half pitch from its pitch, a pitch from
 * the venue).
 */

const toMajor = (m: number) => (m / 100).toFixed(2);
const toMinor = (s: string) => {
  const n = Number(s);
  return Number.isFinite(n) ? Math.round(n * 100) : NaN;
};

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
      <Switch.Control>
        <Switch.Thumb />
      </Switch.Control>
      <Switch.Content className="text-sm">{children}</Switch.Content>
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
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  type?: string;
  className?: string;
  placeholder?: string;
}) {
  return (
    <TextField className={className ?? "w-full"} type={type} value={value} onChange={onChange}>
      <Label>{label}</Label>
      <Input className="w-full" placeholder={placeholder} />
    </TextField>
  );
}

function DayChips({
  value,
  onChange,
}: {
  value: readonly DayOfWeek[];
  onChange: (v: DayOfWeek[]) => void;
}) {
  return (
    <div aria-label="Days" className="flex flex-wrap gap-1.5" role="group">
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
  const [hourly, setHourly] = useState(toMajor(basePricing.hourlyMinor));
  const [peakOn, setPeakOn] = useState(basePricing.peakHourlyMinor !== null);
  const [peakRate, setPeakRate] = useState(
    toMajor(basePricing.peakHourlyMinor ?? basePricing.hourlyMinor),
  );
  const [peakDays, setPeakDays] = useState<DayOfWeek[]>([
    ...(basePricing.peak[0]?.weekdays ?? [0, 1, 2, 3, 4]),
  ]);
  const [peakFrom, setPeakFrom] = useState(basePricing.peak[0]?.from ?? "17:00");
  const [peakTo, setPeakTo] = useState(basePricing.peak[0]?.to ?? "21:00");

  // public booking
  const [pub, setPub] = useState<PublicBookingRules>(
    f.profile.publicBooking ?? DEFAULT_PUBLIC_RULES,
  );

  const [problem, setProblem] = useState<string | null>(null);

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
    pub,
  });
  const [initialSnapshot] = useState(snapshot);
  const [blocksDirty, setBlocksDirty] = useState(false);
  const [subdivideDirty, setSubdivideDirty] = useState(false);
  const detailsDirty = canManage && snapshot !== initialSnapshot;
  const isDirty = detailsDirty || blocksDirty || subdivideDirty;

  const buildHours = (): WeeklyHours | null =>
    inheritHours ? null : hours.map((i) => (i ? [i] : []));
  const buildPricing = (): FacilityPricing | null =>
    inheritPricing
      ? null
      : {
          currency,
          hourlyMinor: toMinor(hourly),
          peakHourlyMinor: peakOn ? toMinor(peakRate) : null,
          peak: peakOn ? [{ weekdays: peakDays, from: peakFrom, to: peakTo }] : [],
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
      notify.success(`${name} saved`);
      layer.forceClose();
    } catch (e) {
      setProblem(errorMessage(e));
    }
  };

  return (
    <ResourceDrawer
      meta={
        <span className="type-small text-muted">
          {FACILITY_KIND_LABEL[r.kind as FacilityKind]} · {f.branchName}
        </span>
      }
      primary={
        canManage
          ? { label: "Save", onPress: () => void save(), isPending: update.isPending }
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
          <p className="type-small rounded-md bg-danger/10 px-3 py-2 text-danger" role="alert">
            {problem}
          </p>
        ) : null}

        <DrawerSection title="Details">
          <div className="grid gap-3 sm:grid-cols-2">
            <Text label="Name" value={name} onChange={setName} />
            <Text label="Capacity (people)" type="number" value={capacity} onChange={setCapacity} />
            <Text
              className="w-full sm:col-span-2"
              label="Notes"
              value={notes}
              onChange={setNotes}
            />
          </div>
        </DrawerSection>

        <DrawerSection title="Opening hours">
          {!isRoot ? (
            <Toggle isDisabled={!canManage} isSelected={inheritHours} onChange={setInheritHours}>
              Same as {f.hoursFrom && f.hoursFrom !== r.id ? "the parent space" : "the venue"}
            </Toggle>
          ) : null}
          <div className="mt-3 grid gap-2">
            {WEEKDAYS.map((d) => {
              const i = inheritHours ? (f.hours[d]?.[0] ?? null) : hours[d];
              return (
                <div key={d} className="grid grid-cols-[3rem_1fr_1fr_auto] items-end gap-2">
                  <span className="type-small pb-2 font-semibold">{WEEKDAY_LABEL[d]}</span>
                  {i ? (
                    <>
                      <TextField
                        isDisabled={inheritHours || !canManage}
                        type="time"
                        value={i.open}
                        onChange={(v) =>
                          setHours((h) => h.map((x, k) => (k === d && x ? { ...x, open: v } : x)))
                        }
                      >
                        <Label className="sr-only">{WEEKDAY_LABEL[d]} opens</Label>
                        <Input />
                      </TextField>
                      <TextField
                        isDisabled={inheritHours || !canManage}
                        type="time"
                        value={i.close === "24:00" ? "23:59" : i.close}
                        onChange={(v) =>
                          setHours((h) =>
                            h.map((x, k) =>
                              k === d && x ? { ...x, close: v === "23:59" ? "24:00" : v } : x,
                            ),
                          )
                        }
                      >
                        <Label className="sr-only">{WEEKDAY_LABEL[d]} closes</Label>
                        <Input />
                      </TextField>
                    </>
                  ) : (
                    <span className="type-small col-span-2 pb-2 text-muted">Closed</span>
                  )}
                  <Button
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
                    {i ? "Close" : "Open"}
                  </Button>
                </div>
              );
            })}
          </div>
        </DrawerSection>

        <DrawerSection title="Hire pricing">
          {!isRoot ? (
            <Toggle
              isDisabled={!canManage}
              isSelected={inheritPricing}
              onChange={setInheritPricing}
            >
              Same price as the parent space
            </Toggle>
          ) : null}
          {inheritPricing && f.pricing ? (
            <p className="type-small mt-2 text-muted">
              {minor(f.pricing.hourlyMinor, f.pricing.currency)} / hour
              {f.pricing.peakHourlyMinor !== null
                ? ` · peak ${minor(f.pricing.peakHourlyMinor, f.pricing.currency)} (${f.pricing.peak.map(describePeak).join("; ")})`
                : ""}
            </p>
          ) : (
            <div className="mt-3 grid gap-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <Text
                  label={`Per hour (${currency})`}
                  type="number"
                  value={hourly}
                  onChange={setHourly}
                />
                <Toggle isDisabled={!canManage} isSelected={peakOn} onChange={setPeakOn}>
                  Peak pricing
                </Toggle>
              </div>
              {peakOn ? (
                <div className="grid gap-3 rounded-md border border-separator p-3">
                  <Text
                    label={`Peak per hour (${currency})`}
                    type="number"
                    value={peakRate}
                    onChange={setPeakRate}
                  />
                  <DayChips value={peakDays} onChange={setPeakDays} />
                  <div className="grid grid-cols-2 gap-3">
                    <Text label="From" type="time" value={peakFrom} onChange={setPeakFrom} />
                    <Text label="To" type="time" value={peakTo} onChange={setPeakTo} />
                  </div>
                </div>
              ) : null}
            </div>
          )}
        </DrawerSection>

        <DrawerSection title="Public booking in the app">
          <Toggle
            isDisabled={!canManage}
            isSelected={pub.enabled}
            onChange={(enabled) => setPub((p) => ({ ...p, enabled }))}
          >
            Families can book this space
          </Toggle>
          {pub.enabled ? (
            <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
              {(
                [
                  ["slotMinutes", "Slot (min)"],
                  ["minMinutes", "Shortest (min)"],
                  ["maxMinutes", "Longest (min)"],
                  ["horizonDays", "Days ahead"],
                  ["cancelHours", "Cancel cut-off (h)"],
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
    if (!start || !end) return setError("Choose when it starts and ends");
    try {
      const r = await add.mutateAsync({ ...input(), dryRun: true });
      setClashes({ bookings: r.clashingBookings.length, sessions: r.clashingSessions.length });
    } catch (e) {
      setError(errorMessage(e));
    }
  };
  const commit = async () => {
    try {
      await add.mutateAsync({ ...input(), cancelClashingBookings: cancelBookings });
      notify.success(`${kind === "maintenance" ? "Maintenance" : "Blackout"} added`);
      setReason("");
      setStart("");
      setEnd("");
      setClashes(null);
      setCancelBookings(false);
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  return (
    <DrawerSection title="Blackouts & maintenance">
      {f.blocks.length ? (
        <ul className="grid gap-2">
          {f.blocks.map((b) => (
            <li
              key={b.id}
              className="flex items-center gap-2 rounded-md border border-separator px-3 py-2"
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
                      () => notify.success("Reopened"),
                      (e: unknown) =>
                        notify.danger("Couldn't remove", { description: errorMessage(e) }),
                    )
                  }
                >
                  Remove
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="type-small text-muted">Nothing planned.</p>
      )}
      {canManage ? (
        <div className="mt-3 grid gap-3 rounded-md border border-separator p-3">
          <div className="flex gap-2" role="group" aria-label="Kind">
            {(["maintenance", "blackout"] as const).map((k) => (
              <Button
                key={k}
                aria-pressed={kind === k}
                size="sm"
                variant={kind === k ? "primary" : "secondary"}
                onPress={() => setKind(k)}
              >
                {k === "maintenance" ? "Maintenance window" : "Blackout dates"}
              </Button>
            ))}
          </div>
          <Text label="Reason (staff and hirers see it)" value={reason} onChange={setReason} />
          <div className="grid gap-3 sm:grid-cols-2">
            <Text
              label={kind === "blackout" ? "First day" : "Starts"}
              type={kind === "blackout" ? "date" : "datetime-local"}
              value={kind === "blackout" ? start.slice(0, 10) : start}
              onChange={setStart}
            />
            <Text
              label={kind === "blackout" ? "Last day" : "Ends"}
              type={kind === "blackout" ? "date" : "datetime-local"}
              value={kind === "blackout" ? end.slice(0, 10) : end}
              onChange={setEnd}
            />
          </div>
          {clashes ? (
            <div className="type-small grid gap-2">
              <p>
                {clashes.bookings || clashes.sessions
                  ? `Clashes with ${clashes.bookings} booking${clashes.bookings === 1 ? "" : "s"} and ${clashes.sessions} session${clashes.sessions === 1 ? "" : "s"}. Sessions stay — move them on the schedule.`
                  : "No bookings or sessions clash."}
              </p>
              {clashes.bookings ? (
                <Checkbox isSelected={cancelBookings} onChange={setCancelBookings}>
                  <Checkbox.Content>
                    <Checkbox.Control>
                      <Checkbox.Indicator />
                    </Checkbox.Control>
                    <span>Cancel the clashing bookings (unpaid orders are voided)</span>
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
              Check clashes
            </Button>
            <Button
              isDisabled={!clashes || (clashes.bookings > 0 && !cancelBookings)}
              isPending={add.isPending && !!clashes}
              size="sm"
              onPress={() => void commit()}
            >
              Add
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
    <DrawerSection title="Divide into parts">
      <p className="type-small mb-3 text-muted">
        {f.childIds.length
          ? `Already has ${f.childIds.length} part${f.childIds.length === 1 ? "" : "s"}. New parts are added alongside.`
          : "Booking the whole space blocks every part; parts can be booked side by side."}
      </p>
      <div className="grid gap-3 sm:grid-cols-[8rem_1fr]">
        <Text
          label="Parts"
          type="number"
          value={String(count)}
          onChange={(v) => {
            const n = Math.max(2, Math.min(12, Number(v) || 2));
            setCount(n);
            setNames(suggestSubdivisionNames(f.resource.kind as FacilityKind, n).join(", "));
          }}
        />
        <Text label="Names (comma separated)" value={names} onChange={setNames} />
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
                notify.success(`${f.resource.name} divided into ${parts.length}`);
              },
              (e: unknown) => setError(errorMessage(e)),
            )
        }
      >
        Divide
      </Button>
    </DrawerSection>
  );
}
