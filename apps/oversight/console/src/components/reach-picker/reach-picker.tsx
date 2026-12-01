import {
  reachSelectionOf,
  reachWireOf,
  type AccessReach,
  type AuthorityReach,
  type ReachOptions,
  type ReachSelection,
  type SportKey,
} from "@academorix/oversight-api";
import { useReachOptions } from "@academorix/oversight-api/react";
import { Xmark } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useState } from "react";

import { ChoiceCards } from "@/components/fields/fields";
import { QueryState } from "@/components/kit/kit";
import { IconButton } from "@/components/kit-console/icon-button";
import { Notice } from "@/components/notice/notice";
import { Picker } from "@/components/picker/picker";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import { reachGrantOf } from "@/functions/members.function";
import { useNames } from "@/functions/names.function";
import {
  addPlace,
  addSport,
  idsOf,
  kindOf,
  notYetChosen,
  offeredKinds,
  removePlace,
  removeSport,
  shortfall,
  sportsOf,
  switchKind,
} from "@/functions/reach-draft.function";

/*
 * The one reach picker (the invite sheet, the edit sheet and the sign-in groups): the whole authority, some
 * offices, some areas, or the whole authority for some sports, and for offices and areas an optional sports
 * limit. The places and the kinds are the server's (`getReachOptions`: a caller can give nothing wider than
 * their own reach), the choice is the package's `ReachSelection`, and the value the form holds is the wire's
 * grant (`AuthorityReach`) or `null` while it is not whole, so a form never sends half a reach. A reach set
 * in another way (offices together with areas) stays exactly as saved until the person chooses again.
 */

/** A reach in words, for a table cell, a chip or a line of a sheet. */
export function useReachText() {
  const { t, td, text } = useI18n();
  const { list } = useFmt();
  const names = useNames();
  const sportNames = (sports: readonly SportKey[]) =>
    list(sports.map((s) => td(`oversight.sport.${s}`, s)));
  const grantText = (grant: AuthorityReach, authority: string): string => {
    const sports = grant.sports?.length ? sportNames(grant.sports) : null;
    if (grant.allReach)
      return sports
        ? t("oversight.reach.text.sports", { authority, sports })
        : t("oversight.access.reach.all", { authority });
    const places = list([
      ...grant.officeIds.map((id) => names.office(id)),
      ...grant.areaIds.map((id) => names.area(id)),
    ]);
    return sports ? t("oversight.reach.text.limited", { places, sports }) : places;
  };
  return {
    grantText,
    /** A row of the officials list: also the reach the invitation fixed (an outside reviewer's sport, public facts, read only). */
    accessText: (reach: AccessReach, authority: string): string => {
      const grant = reachGrantOf(reach);
      if (grant) return grantText(grant, authority);
      switch (reach.kind) {
        case "sport":
          return t("oversight.access.reach.sport", {
            sport: td(`oversight.sport.${reach.sport}`, reach.sport),
            organisation: text(reach.organisation),
          });
        case "public_facts":
          return t("oversight.access.reach.publicFacts");
        default:
          return t("oversight.access.reach.readOnly", { authority });
      }
    },
  };
}

/** The chosen places or sports as removable rows. */
function ChosenList({
  label,
  rows,
  onRemove,
}: {
  label: string;
  rows: readonly { id: string; name: string; detail?: string }[];
  onRemove: (id: string) => void;
}) {
  const { t } = useI18n();
  if (!rows.length) return <p className="text-sm text-muted">{t("oversight.reach.none")}</p>;
  return (
    <ul aria-label={label} className="space-y-1.5">
      {rows.map((r) => (
        <li
          key={r.id}
          className="flex min-w-0 items-center gap-2 rounded-surface border border-separator px-3 py-2 text-sm"
        >
          <span className="min-w-0 flex-1">
            <span className="block wrap-break-word">{r.name}</span>
            {r.detail ? <span className="block text-xs text-muted">{r.detail}</span> : null}
          </span>
          <IconButton
            label={t("oversight.reach.remove", { name: r.name })}
            onPress={() => onRemove(r.id)}
          >
            <Xmark aria-hidden className="size-4" />
          </IconButton>
        </li>
      ))}
    </ul>
  );
}

function SportsField({
  options,
  value,
  required,
  onChange,
}: {
  options: ReachOptions;
  value: ReachSelection;
  /** The kind `sports` needs at least one; offices and areas may leave it empty ("(optional)"). */
  required: boolean;
  onChange: (next: ReachSelection) => void;
}) {
  const { t, td } = useI18n();
  const chosen = sportsOf(value);
  const rest = notYetChosen(
    options.sports.map((s) => ({ id: s, label: td(`oversight.sport.${s}`, s) })),
    chosen,
  );
  return (
    <div className="space-y-2">
      <ChosenList
        label={t("oversight.reach.chosen.sports")}
        rows={chosen.map((s) => ({ id: s, name: td(`oversight.sport.${s}`, s) }))}
        onRemove={(id) => onChange(removeSport(value, id as SportKey))}
      />
      {chosen.length >= options.max.sports ? (
        <p className="text-xs text-muted">
          {t("oversight.reach.max", { max: options.max.sports })}
        </p>
      ) : (
        <Picker
          description={required ? undefined : t("oversight.reach.sports.limitHint")}
          isOptional={!required}
          isRequired={required}
          label={required ? t("oversight.reach.add.sports") : t("oversight.reach.sports.limit")}
          options={rest}
          value={null}
          onChange={(id) => {
            if (id) onChange(addSport(value, id as SportKey, options.max.sports));
          }}
        />
      )}
    </div>
  );
}

function PlacesField({
  options,
  value,
  onChange,
}: {
  options: ReachOptions;
  value: ReachSelection;
  onChange: (next: ReachSelection) => void;
}) {
  const { t, text } = useI18n();
  const names = useNames();
  const offices = value.kind === "offices";
  const chosen = idsOf(value);
  const max = offices ? options.max.offices : options.max.areas;
  const all = offices
    ? options.offices.map((o) => ({ id: o.officeId, label: text(o.name) }))
    : options.areas.map((a) => ({
        id: a.areaId,
        label: text(a.name),
        textValue: a.officeId ? names.office(a.officeId) : undefined,
      }));
  const detailOf = (id: string): string | undefined => {
    if (offices) {
      const o = options.offices.find((x) => x.officeId === id);
      return o ? t("oversight.reach.academies", { count: o.academies }) : undefined;
    }
    const office = options.areas.find((x) => x.areaId === id)?.officeId;
    return office ? names.office(office) : undefined;
  };
  return (
    <div className="space-y-2">
      <ChosenList
        label={t(offices ? "oversight.reach.chosen.offices" : "oversight.reach.chosen.areas")}
        rows={chosen.map((id) => ({
          id,
          name: (offices ? names.office(id) : names.area(id)) || id,
          detail: detailOf(id),
        }))}
        onRemove={(id) => onChange(removePlace(value, id))}
      />
      {chosen.length >= max ? (
        <p className="text-xs text-muted">{t("oversight.reach.max", { max })}</p>
      ) : (
        <Picker
          isRequired
          label={t(offices ? "oversight.reach.add.offices" : "oversight.reach.add.areas")}
          options={notYetChosen(all, chosen)}
          value={null}
          onChange={(id) => {
            if (id) onChange(addPlace(value, id, max));
          }}
        />
      )}
    </div>
  );
}

function Inner({
  options,
  value,
  onChange,
  authority,
  invalid,
}: {
  options: ReachOptions;
  value: AuthorityReach | null;
  onChange: (next: AuthorityReach | null) => void;
  authority: string;
  invalid: boolean;
}) {
  const { t } = useI18n();
  const [selection, setSelection] = useState<ReachSelection | null>(() =>
    value ? reachSelectionOf(value) : null,
  );
  // A reach the picker has no choice for (offices together with areas): kept exactly as saved.
  const [kept, setKept] = useState(() => value !== null && reachSelectionOf(value) === null);
  const reachText = useReachText();

  const choose = (next: ReachSelection | null) => {
    setSelection(next);
    onChange(next !== null && shortfall(next) === null ? reachWireOf(next) : null);
  };
  const missing = shortfall(selection);
  const message = invalid
    ? missing === "places"
      ? t("oversight.reach.error.places")
      : missing === "sports"
        ? t("oversight.reach.error.sports")
        : missing === "kind"
          ? t("oversight.reach.error.kind")
          : t("oversight.reach.error.refused")
    : null;

  if (kept && value)
    return (
      <div className="space-y-2">
        <Notice title={t("oversight.reach.kept")}>{reachText.grantText(value, authority)}</Notice>
        <Button
          size="sm"
          variant="secondary"
          onPress={() => {
            setKept(false);
            choose(null);
          }}
        >
          {t("oversight.reach.keptChoose")}
        </Button>
      </div>
    );

  const kind = kindOf(selection);
  const kinds = offeredKinds(options, kind);
  const labelOf = {
    all: t("oversight.access.reach.all", { authority }),
    offices: t("oversight.reach.kind.offices"),
    areas: t("oversight.reach.kind.areas"),
    sports: t("oversight.reach.kind.sports"),
  } as const;
  const hintOf = {
    all: t("oversight.reach.kind.all.hint"),
    offices: t("oversight.reach.kind.offices.hint"),
    areas: t("oversight.reach.kind.areas.hint"),
    sports: t("oversight.reach.kind.sports.hint", { authority }),
  } as const;
  return (
    <div className="space-y-3">
      <ChoiceCards
        columns={2}
        label={t("oversight.access.invite.reach")}
        options={kinds.map((k) => ({ id: k, label: labelOf[k], description: hintOf[k] }))}
        value={kind}
        onChange={(next) => choose(switchKind(selection, next))}
      />
      {selection?.kind === "offices" || selection?.kind === "areas" ? (
        <>
          <PlacesField options={options} value={selection} onChange={choose} />
          <SportsField options={options} required={false} value={selection} onChange={choose} />
        </>
      ) : selection?.kind === "sports" ? (
        <SportsField options={options} required value={selection} onChange={choose} />
      ) : null}
      {message ? (
        <p className="text-sm text-danger" role="alert">
          {message}
        </p>
      ) : null}
    </div>
  );
}

/**
 * `value` is what the form holds: the wire grant, or `null` while no whole reach is chosen. `onChange` is
 * told the same. `invalid` says what is missing or refused, in words, under the choice.
 */
export function ReachPicker({
  value,
  onChange,
  authority,
  invalid = false,
}: {
  value: AuthorityReach | null;
  onChange: (next: AuthorityReach | null) => void;
  /** The authority's short name, for "All of ...". */
  authority: string;
  invalid?: boolean;
}) {
  const query = useReachOptions();
  return (
    <QueryState query={query} rows={3}>
      {(options) => (
        <Inner
          authority={authority}
          invalid={invalid}
          options={options}
          value={value}
          onChange={onChange}
        />
      )}
    </QueryState>
  );
}
