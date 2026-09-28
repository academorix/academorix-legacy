import { useUpdateAttributes } from "@academorix/api/react";
import {
  buildPlayerCard,
  detectEvolution,
  formatSwimTime,
  parseSwimTime,
  sport,
  type AttributeDef,
  type AttributeValues,
  type Id,
} from "@academorix/domain";
import {
  Button,
  Input,
  Label,
  ListBox,
  NumberField,
  Select,
  Switch,
  TextField,
  toast,
} from "@heroui/react";
import { useMemo, useState } from "react";

import { describeError } from "../refine/http-error";
import { PlayerCardPreview } from "./player-card-preview";

type Value = number | string | boolean;
type Draft = Record<string, Value | undefined>;

export interface AssessmentEnrollment {
  id: Id<"enrollment">;
  sportKey: string;
  attributes: AttributeValues;
  team: { name: string };
}

/**
 * Field order: the card's own stats first (in card order), then the grade, then the chips,
 * then anything else in the attribute set — all read from `SportConfig.card` + the attribute
 * set, never from a branch on the sport.
 */
function orderedFields(sportKey: string): AttributeDef[] {
  const cfg = sport(sportKey);
  const defs = cfg.attributeSet.attributes;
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
  canAssess,
  suggested,
  onSaved,
}: {
  enrollment: AssessmentEnrollment;
  athlete: { firstName: string; lastName: string };
  canAssess: boolean;
  suggested?: AttributeValues;
  onSaved?: () => void;
}) {
  const fields = useMemo(() => orderedFields(enrollment.sportKey), [enrollment.sportKey]);
  const [draft, setDraft] = useState<Draft>(() => ({ ...enrollment.attributes, ...suggested }));
  const [times, setTimes] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      fields
        .filter((f) => f.type === "duration")
        .map((f) => {
          const v = suggested?.[f.key] ?? enrollment.attributes[f.key];
          return [f.key, typeof v === "number" ? formatSwimTime(v) : ""];
        }),
    ),
  );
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

  const save = () =>
    update
      .mutateAsync({ enrollmentId: enrollment.id, values: changed })
      .then(() => {
        toast.success(
          evolution ? `Saved — card evolved to ${evolution.toLabel}` : "Assessment saved",
        );
        onSaved?.();
      })
      .catch((e: unknown) => toast.danger(describeError(e)));

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_auto]">
      <form
        aria-label={`Assess ${athlete.firstName} · ${enrollment.team.name}`}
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
            onText={(t) => {
              setTimes((s) => ({ ...s, [f.key]: t }));
              const n = t.trim() === "" ? undefined : parseSwimTime(t);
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
              Save assessment
            </Button>
          ) : (
            <p className="text-sm text-muted">Only this team's coaches can assess.</p>
          )}
          {evolution ? (
            <p aria-live="polite" className="text-sm font-semibold">
              Evolves the card: {evolution.fromLabel} → {evolution.toLabel}
            </p>
          ) : null}
          {badTimes.length ? (
            <p className="text-sm text-danger" role="alert">
              Times look like 31.42 or 1:04.10 — check {badTimes.map((f) => f.label).join(", ")}.
            </p>
          ) : null}
        </div>
      </form>
      <PlayerCardPreview card={preview} />
    </div>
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
  onText: (t: string) => void;
}) {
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
            placeholder="31.42 or 1:04.10"
          />
        </TextField>
      );
    case "select":
      return (
        <Select
          className="w-full"
          isDisabled={disabled}
          name={def.key}
          placeholder="Choose…"
          value={typeof value === "string" && value ? value : null}
          onChange={(k) => onChange(k === null ? undefined : String(k))}
        >
          <Label>{def.label}</Label>
          <Select.Trigger>
            <Select.Value />
            <Select.Indicator />
          </Select.Trigger>
          <Select.Popover>
            <ListBox>
              {(def.options ?? []).map((o) => (
                <ListBox.Item key={o} id={o} textValue={o}>
                  {o}
                  <ListBox.ItemIndicator />
                </ListBox.Item>
              ))}
            </ListBox>
          </Select.Popover>
        </Select>
      );
    case "boolean":
      return (
        <Switch isDisabled={disabled} isSelected={value === true} onChange={(v) => onChange(v)}>
          <Switch.Control>
            <Switch.Thumb />
          </Switch.Control>
          <Switch.Content className="text-sm">{def.label}</Switch.Content>
        </Switch>
      );
  }
}
