import { sportName } from "@/lib/i18n";
import { type SportKey } from "@academorix/domain";
import { useMemo } from "react";

import { TeamAvatar } from "../programme";
import {
  EntityCombobox,
  type EntityComboboxProps,
  type EntityMultiComboboxProps,
} from "./entity-combobox";
import { SelectField } from "./select-field";
import { ALL, SEARCH_THRESHOLD, type PickerOption } from "./types";

/*
 * TeamPicker — the one team selector (spec 056 §13, X.31): every option shows the team's avatar,
 * its name, and "sport · age group" (plus an optional group header such as the branch). Searches
 * name, sport and age group. Pass the teams you already loaded; the picker never fetches.
 */

export interface TeamPickerTeam {
  id: string;
  name: string;
  sportKey: SportKey | string;
  ageGroup?: string | null;
  /** Section header ("Dubai Marina"). */
  group?: string;
  /** A second line instead of "sport · age group". */
  description?: string;
  isDisabled?: boolean;
}

type Base = { teams: readonly TeamPickerTeam[] };
export type TeamComboboxProps =
  | (Base & Omit<EntityComboboxProps, "options" | "renderStart" | "load">)
  | (Base & Omit<EntityMultiComboboxProps, "options" | "renderStart" | "load">);

export function teamDescription(t: Pick<TeamPickerTeam, "sportKey" | "ageGroup">): string {
  return [sportName(t.sportKey), t.ageGroup].filter(Boolean).join(" · ");
}

function useTeamOptions(teams: readonly TeamPickerTeam[]) {
  const byId = useMemo(() => new Map(teams.map((x) => [x.id, x])), [teams]);
  const options = useMemo(
    (): PickerOption[] =>
      teams.map((x) => ({
        id: x.id,
        label: x.name,
        description: x.description ?? teamDescription(x),
        group: x.group,
        isDisabled: x.isDisabled,
        textValue: [x.name, sportName(x.sportKey), x.ageGroup ?? "", x.group ?? ""].join(" "),
      })),
    [teams],
  );
  const renderStart = (o: PickerOption) => {
    const x = byId.get(o.id);
    return x ? <TeamAvatar name={x.name} sportKey={x.sportKey as SportKey} /> : null;
  };
  return { options, renderStart };
}

/** A page / table filter over teams: "All teams" first (id `all`), then the TeamPicker rows. */
export function TeamFilterSelect({
  label,
  allLabel,
  teams,
  value,
  onChange,
  className,
  hideLabel,
}: {
  label: string;
  allLabel: string;
  teams: readonly TeamPickerTeam[];
  value: string;
  onChange: (value: string) => void;
  className?: string;
  hideLabel?: boolean;
}) {
  const { options, renderStart } = useTeamOptions(teams);
  const all = useMemo(() => [{ id: ALL, label: allLabel }, ...options], [options, allLabel]);
  return (
    <SelectField
      className={className ?? "w-full sm:w-52"}
      hideLabel={hideLabel}
      label={label}
      multiple={false}
      options={all}
      renderStart={renderStart}
      searchable={options.length > SEARCH_THRESHOLD}
      value={value}
      onChange={(id) => onChange(id ?? ALL)}
    />
  );
}

export function TeamCombobox({ teams, ...rest }: TeamComboboxProps) {
  const { options, renderStart } = useTeamOptions(teams);
  return rest.multiple ? (
    <EntityCombobox {...rest} options={options} renderStart={renderStart} />
  ) : (
    <EntityCombobox
      {...(rest as Omit<EntityComboboxProps, "options">)}
      options={options}
      renderStart={renderStart}
    />
  );
}
