import { useT } from "@/lib/i18n";
import { useTenantContext, useUpdateAttributes } from "@academorix/api/react";
import {
  activeAttributes,
  buildPlayerCard,
  detectEvolution,
  formatSwimTime,
  parseSwimTime,
  sport,
  type AttributeDef,
  type AttributeValues,
  type Id,
  type TenantSport,
} from "@academorix/domain";
import { Button, Input, Label, NumberField, Switch, TextField } from "@heroui/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useBlocker } from "react-router";

import { ConfirmDialog } from "../crud/confirm-dialog";
import { useDiscardSpec, useOptionalOverlayLayer } from "../drawer";
import { notify } from "@/components/platform/notify";
import { PlayerCardPreview } from "./player-card-preview";
import { EnumCombobox } from "../pickers";
import { FromTo } from "../from-to";

type Value = number | string | boolean;
type Draft = Record<string, Value | undefined>;

/** Order-independent snapshot of a draft (unset values ignored) for the dirty check. */
const snapshot = (d: Draft) =>
  JSON.stringify(
    Object.keys(d)
      .filter((k) => d[k] !== undefined)
      .sort()
      .map((k) => [k, d[k]]),
  );

export interface AssessmentEnrollment {
  id: Id<"enrollment">;
  sportKey: string;
  attributes: AttributeValues;
  team: { name: string };
}

/**
 * Field order: the card's own stats first (in card order), then the grade, then the chips,
 * then anything else in the attribute set — all read from `SportConfig.card` + the attribute
 * set, never from a branch on the sport. Only the academy's active subset (`overlay`) is offered.
 */
function orderedFields(sportKey: string, overlay?: readonly TenantSport[]): AttributeDef[] {
  const cfg = sport(sportKey);
  const defs = activeAttributes(cfg.key, overlay);
  const keys = [
    ...cfg.card.stats.filter((s) => s.source === "attribute").map((s) => s.key),
    ...(cfg.card.grade ? [cfg.card.grade.attribute, cfg.card.grade.stripesAttribute] : []),
    ...(cfg.card.position ? [cfg.card.position] : []),
    ...cfg.card.meta,
  ];
  const seen = new Set<string>();
  const out: AttributeDef[] = [];
  for (const k of [...keys, ...defs.map((d) => d.key)]) {
    const d = defs.find((x) => x.key === k);
    if (d && !seen.has(k)) {
      seen.add(k);
      out.push(d);
    }
  }
  return out;
}

/**
 * Assessment entry per sport (console): the fields come from the sport's `SportConfig.card`
 * and attribute set — ratings 1–99, swim times as m:ss.hh, belt + stripes, selects — with a
 * live card preview that shows the deltas and whether this assessment evolves the card.
 *
 * `suggested` pre-fills values a coach already approved elsewhere (e.g. accepted Footbar
 * deltas); nothing here applies an unapproved suggestion. Saving sends only changed values
 * through `useUpdateAttributes` (idempotency key added by the hook); the server decides who may
 * assess — `canAssess` only hides the form, and a refusal shows as a toast.
 */
export function AssessmentEntry({
  enrollment,
  athlete,
  photoUrl,
  canAssess,
  suggested,
  onSaved,
}: {
  enrollment: AssessmentEnrollment;
  athlete: { firstName: string; lastName: string };
  photoUrl?: string | null;
  canAssess: boolean;
  suggested?: AttributeValues;
  onSaved?: () => void;
}) {
  const t = useT();
  const overlay = useTenantContext().data?.tenant.sports;
  const fields = useMemo(
    () => orderedFields(enrollment.sportKey, overlay),
    [enrollment.sportKey, overlay],
  );
  const [initialDraft] = useState<Draft>(() => ({ ...enrollment.attributes, ...suggested }));
  const [draft, setDraft] = useState<Draft>(initialDraft);
  const [initialTimes] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      fields
        .filter((f) => f.type === "duration")
        .map((f) => {
          const v = suggested?.[f.key] ?? enrollment.attributes[f.key];
          return [f.key, typeof v === "number" ? formatSwimTime(v) : ""];
        }),
    ),
  );
  const [times, setTimes] = useState<Record<string, string>>(initialTimes);
  // What the form opened with (or last saved): edits against it are unsaved changes.
  const [baseline, setBaseline] = useState(() => ({
    draft: snapshot(initialDraft),
    times: JSON.stringify(initialTimes),
  }));
  const unsaved = snapshot(draft) !== baseline.draft || JSON.stringify(times) !== baseline.times;
  const discardPrompt = useUnsavedAssessmentGuard(canAssess && unsaved);
  const update = useUpdateAttributes();

  const values = useMemo(
    () =>
      Object.fromEntries(
        Object.entries(draft).filter(([, v]) => v !== undefined),
      ) as AttributeValues,
    [draft],
  );
  const before = useMemo(
    () =>
      buildPlayerCard({
        sportKey: enrollment.sportKey,
        values: enrollment.attributes,
        athlete,
        group: enrollment.team.name,
      }),
    [enrollment, athlete],
  );
  const preview = useMemo(
    () =>
      buildPlayerCard({
        sportKey: enrollment.sportKey,
        values,
        previous: enrollment.attributes,
        athlete,
        group: enrollment.team.name,
      }),
    [enrollment, values, athlete],
  );
  const evolution = detectEvolution(before, preview);

  const badTimes = fields.filter(
    (f) =>
      f.type === "duration" &&
      (times[f.key] ?? "").trim() !== "" &&
      parseSwimTime(times[f.key]!) === null,
  );
  const changed: Record<string, Value> = {};
  for (const [k, v] of Object.entries(values)) if (enrollment.attributes[k] !== v) changed[k] = v;
  const dirty = Object.keys(changed).length > 0;

  const set = (key: string, v: Value | undefined) => setDraft((d) => ({ ...d, [key]: v }));

  const save = () => {
    const saved = { draft: snapshot(draft), times: JSON.stringify(times) };
    return update
      .mutateAsync({ enrollmentId: enrollment.id, values: changed })
      .then(() => {
        setBaseline(saved);
        notify.success(
          evolution
            ? t("console.playerCard.savedEvolved", { to: evolution.toLabel })
            : t("console.playerCard.assessmentSaved"),
        );
        onSaved?.();
      })
      .catch((e: unknown) => notify.apiError(e));
  };

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_auto]">
      <form
        aria-label={t("console.playerCard.assessAthlete", {
          athlete: athlete.firstName,
          team: enrollment.team.name,
        })}
        className="grid gap-4 sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (canAssess && dirty && badTimes.length === 0) void save();
        }}
      >
        {fields.map((f) => (
          <Field
            key={f.key}
            def={f}
            disabled={!canAssess}
            text={times[f.key] ?? ""}
            value={draft[f.key]}
            onChange={(v) => set(f.key, v)}
            onText={(text) => {
              setTimes((s) => ({ ...s, [f.key]: text }));
              const n = text.trim() === "" ? undefined : parseSwimTime(text);
              if (n !== null) set(f.key, n);
            }}
          />
        ))}
        <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
          {canAssess ? (
            <Button
              isDisabled={!dirty || badTimes.length > 0}
              isPending={update.isPending}
              type="submit"
            >
              {t("console.player-card.assessmentEntry.saveAssessment")}
            </Button>
          ) : (
            <p className="type-small text-muted">
              {t("console.player-card.assessmentEntry.onlyThisTeamSCoaches")}
            </p>
          )}
          {evolution ? (
            <p aria-live="polite" className="type-small font-semibold">
              {t("console.player-card.assessmentEntry.evolvesTheCard")}{" "}
              <FromTo from={evolution.fromLabel} to={evolution.toLabel} />
            </p>
          ) : null}
          {badTimes.length ? (
            <p className="type-small text-danger" role="alert">
              Times look like 31.42 or 1:04.10 — check {badTimes.map((f) => f.label).join(", ")}.
            </p>
          ) : null}
        </div>
      </form>
      <PlayerCardPreview card={preview} photoUrl={photoUrl} />
      {discardPrompt}
    </div>
  );
}

/** Per layer: the assessment cards on it that hold unsaved edits. */
const dirtyCards = new WeakMap<(dirty: boolean) => void, Set<object>>();

/**
 * The assessment lives in the athlete drawer's Card tab (a plain form, not a drawer form):
 * report unsaved edits to the enclosing layer, so ×, Cancel, Esc and backdrop ask "Discard
 * unsaved changes?", and ask the same before route navigation (sidebar, Back). Each card
 * registers itself per layer, so the layer is clean only once every card is; an untouched
 * entry never clears another form's dirty flag on the same layer. Returns the navigation
 * prompt to render.
 */
function useUnsavedAssessmentGuard(dirty: boolean) {
  const discardSpec = useDiscardSpec();
  const layer = useOptionalOverlayLayer();
  const setDirty = layer?.setDirty;
  const [card] = useState(() => ({}));
  const proceeding = useRef(false);

  useEffect(() => {
    if (!setDirty) return;
    let cards = dirtyCards.get(setDirty);
    if (!cards) dirtyCards.set(setDirty, (cards = new Set()));
    if (dirty) {
      cards.add(card);
      setDirty(true);
    } else if (cards.delete(card) && cards.size === 0) {
      setDirty(false);
    }
  }, [dirty, setDirty, card]);
  useEffect(
    () => () => {
      if (!setDirty) return;
      const cards = dirtyCards.get(setDirty);
      if (cards?.delete(card) && cards.size === 0) setDirty(false);
    },
    [setDirty, card],
  );

  const blocker = useBlocker(({ currentLocation, nextLocation }) => {
    const live = layer ? layer.isDirtyNow() : dirty;
    return live && currentLocation.pathname !== nextLocation.pathname;
  });

  return (
    <ConfirmDialog
      isOpen={blocker.state === "blocked"}
      spec={discardSpec}
      onConfirm={() => {
        proceeding.current = true;
        if (setDirty) dirtyCards.get(setDirty)?.clear();
        layer?.setDirty(false);
        blocker.proceed?.();
      }}
      onOpenChange={(open) => {
        if (open) return;
        if (!proceeding.current) blocker.reset?.();
        proceeding.current = false;
      }}
    />
  );
}

function Field({
  def,
  value,
  text,
  disabled,
  onChange,
  onText,
}: {
  def: AttributeDef;
  value: Value | undefined;
  text: string;
  disabled: boolean;
  onChange: (v: Value | undefined) => void;
  onText: (text: string) => void;
}) {
  const t = useT();
  switch (def.type) {
    case "rating":
    case "number":
      return (
        <NumberField
          className="w-full"
          isDisabled={disabled}
          maxValue={def.max}
          minValue={def.min}
          name={def.key}
          value={typeof value === "number" ? value : NaN}
          onChange={(n) => onChange(Number.isNaN(n) ? undefined : n)}
        >
          <Label>
            {def.label}
            {def.type === "rating" ? ` (${def.min ?? 1}–${def.max ?? 99})` : ""}
          </Label>
          <NumberField.Group>
            <NumberField.DecrementButton />
            <NumberField.Input className="w-full" />
            <NumberField.IncrementButton />
          </NumberField.Group>
        </NumberField>
      );
    case "duration":
      return (
        <TextField
          className="w-full"
          isDisabled={disabled}
          isInvalid={text.trim() !== "" && parseSwimTime(text) === null}
          name={def.key}
          value={text}
          onChange={onText}
        >
          <Label>{def.label}</Label>
          <Input
            className="w-full tabular-nums"
            inputMode="decimal"
            placeholder={t("console.playerCard.timePlaceholder")}
          />
        </TextField>
      );
    case "select":
      return (
        <EnumCombobox
          isDisabled={disabled}
          label={def.label}
          name={def.key}
          options={(def.options ?? []).map((o) => ({ id: o, label: o }))}
          value={typeof value === "string" && value ? value : null}
          onChange={(k) => onChange(k === null ? undefined : k)}
        />
      );
    case "boolean":
      return (
        <Switch isDisabled={disabled} isSelected={value === true} onChange={(v) => onChange(v)}>
          <Switch.Content className="type-small">
            <Switch.Control>
              <Switch.Thumb />
            </Switch.Control>
            {def.label}
          </Switch.Content>
        </Switch>
      );
  }
}
