import type { AdminTeamRow, BulkEditTeamsResult, TeamBulkField } from "@academorix/api";
import { useAdminStaff, useBulkEditTeams } from "@academorix/api/react";
import type { Id, TeamLevel } from "@academorix/domain";
import { Description, FieldError, Input, Label, NumberField, TextField } from "@heroui/react";
import { useState } from "react";

import { notify } from "@/components/platform/notify";
import { SuccessState } from "@/components/platform/success-state";
import { useT } from "@/lib/i18n";

import { OverlayForm, OverlaySheet, ResourceDrawer, useOverlayLayer } from "../drawer";
import { LEVEL_KEY } from "../labels";
import { EntityCombobox, EnumCombobox } from "../pickers";

/*
 * Teams → bulk "Change field" (T19): one field (head coach, age group, level or capacity) set on
 * every selected team through `PUT /tenancy/teams/bulk-edit` (`useBulkEditTeams`). The server
 * checks `structure.edit` on each team and answers per team; the last step is the shared
 * SuccessState with changed · already set · not changed, and the teams not changed listed with
 * their reason. A team never changes branch here (that would move it under rosters and sessions).
 */

const FIELDS: readonly TeamBulkField[] = ["headCoach", "ageGroup", "level", "capacity"];
const CAPACITY_MIN = 1;
const CAPACITY_MAX = 200;

export function ChangeFieldSheet({
  teams,
  onClose,
}: {
  teams: readonly AdminTeamRow[] | null;
  onClose: () => void;
}) {
  const t = useT();
  return (
    <OverlaySheet
      ariaLabel={t("console.teams.changeField.title")}
      isOpen={teams !== null}
      size="md"
      onOpenChange={(o) => !o && onClose()}
    >
      {teams ? <Body teams={teams} /> : null}
    </OverlaySheet>
  );
}

function Body({ teams }: { teams: readonly AdminTeamRow[] }) {
  const t = useT();
  const layer = useOverlayLayer();
  const staff = useAdminStaff();
  const write = useBulkEditTeams();
  const [field, setField] = useState<TeamBulkField | null>(null);
  const [coach, setCoach] = useState<string | null>(null);
  const [ageGroup, setAgeGroup] = useState("");
  const [level, setLevel] = useState<string | null>(null);
  const [capacity, setCapacity] = useState<number>(Number.NaN);
  const [done, setDone] = useState<BulkEditTeamsResult | null>(null);

  const fieldLabel: Record<TeamBulkField, string> = {
    headCoach: t("console.teams.form.headCoach"),
    ageGroup: t("console.teams.form.ageGroup"),
    level: t("console.teams.form.level"),
    capacity: t("console.teams.form.capacity"),
  };
  const capacityOk =
    Number.isInteger(capacity) && capacity >= CAPACITY_MIN && capacity <= CAPACITY_MAX;
  const ready =
    (field === "headCoach" && !!coach) ||
    (field === "ageGroup" && ageGroup.trim() !== "") ||
    (field === "level" && !!level) ||
    (field === "capacity" && capacityOk);

  const run = async () => {
    if (!field || !ready) return;
    try {
      const r = await write.mutateAsync({
        teamIds: teams.map((row) => row.team.id as Id<"team">),
        field,
        ...(field === "headCoach" ? { headCoachStaffId: coach as Id<"staff"> } : {}),
        ...(field === "ageGroup" ? { ageGroup: ageGroup.trim() } : {}),
        ...(field === "level" ? { level: level! } : {}),
        ...(field === "capacity" ? { capacity } : {}),
      });
      setDone(r);
    } catch (e) {
      notify.apiError(e);
    }
  };

  if (done) {
    const nameOf = new Map(teams.map((row) => [row.team.id as string, row.team.name]));
    const notChanged = done.results.filter(
      (r) => r.outcome === "not_found" || r.outcome === "refused",
    );
    const unchanged = done.results.filter((r) => r.outcome === "unchanged").length;
    return (
      <ResourceDrawer
        hideCancel
        primary={{ label: t("console.import.finish"), onPress: () => layer.forceClose() }}
        title={t("console.teams.changeField.title")}
      >
        <SuccessState
          countLabels={{
            skipped: t("console.teams.changeField.alreadySet"),
            failed: t("console.teams.changeField.notChanged"),
          }}
          counts={{ updated: done.updated, skipped: unchanged, failed: notChanged.length }}
          next={t("console.teams.changeField.next")}
          title={t("console.teams.changeField.done", { count: done.updated })}
          onFinish={() => layer.forceClose()}
        >
          {notChanged.length ? (
            <section aria-label={t("console.teams.changeField.failedList")} className="space-y-2">
              <h3 className="type-small font-semibold">
                {t("console.teams.changeField.failedList")}
              </h3>
              <ul className="space-y-1">
                {notChanged.map((r) => (
                  <li key={r.teamId} className="type-small text-muted">
                    <span className="text-foreground">{nameOf.get(r.teamId) ?? r.teamId}</span>
                    {" · "}
                    {r.outcome === "not_found"
                      ? t("console.teams.changeField.notFound")
                      : (r.reason ?? t("console.teams.changeField.notChanged"))}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </SuccessState>
      </ResourceDrawer>
    );
  }

  return (
    <ResourceDrawer
      primary={{
        label: t("console.teams.changeField.save", { count: teams.length }),
        onPress: () => void run(),
        isPending: write.isPending,
        isDisabled: write.isPending || !ready,
      }}
      subtitle={t("console.teams.changeField.subtitle", { count: teams.length })}
      title={t("console.teams.changeField.title")}
    >
      <OverlayForm
        className="space-y-4"
        id="bulk-change-field"
        isDirty={field !== null}
        onSubmit={(e) => {
          e.preventDefault();
          void run();
        }}
      >
        <EnumCombobox
          isRequired
          clearable={false}
          label={t("console.teams.changeField.field")}
          options={FIELDS.map((f) => ({ id: f, label: fieldLabel[f] }))}
          value={field}
          onChange={(v) => setField((v as TeamBulkField | null) ?? null)}
        />
        {field === "headCoach" ? (
          <EntityCombobox
            isRequired
            isLoading={staff.isPending}
            label={fieldLabel.headCoach}
            options={(staff.data ?? []).map((s) => ({
              id: s.staff.id,
              label: s.staff.displayName,
              description: s.email,
            }))}
            value={coach}
            onChange={setCoach}
          />
        ) : null}
        {field === "ageGroup" ? (
          <TextField isRequired maxLength={40} value={ageGroup} onChange={setAgeGroup}>
            <Label>{fieldLabel.ageGroup}</Label>
            <Input placeholder={t("console.teams.form.ageGroupPlaceholder")} />
          </TextField>
        ) : null}
        {field === "level" ? (
          <EnumCombobox
            isRequired
            clearable={false}
            label={fieldLabel.level}
            options={(Object.keys(LEVEL_KEY) as TeamLevel[]).map((l) => ({
              id: l,
              label: t(LEVEL_KEY[l]),
            }))}
            value={level}
            onChange={setLevel}
          />
        ) : null}
        {field === "capacity" ? (
          <NumberField
            isRequired
            isInvalid={!Number.isNaN(capacity) && !capacityOk}
            maxValue={CAPACITY_MAX}
            minValue={CAPACITY_MIN}
            value={capacity}
            onChange={(v) => setCapacity(Number.isNaN(v) ? Number.NaN : Math.round(v))}
          >
            <Label>{fieldLabel.capacity}</Label>
            <NumberField.Group>
              <NumberField.DecrementButton />
              <NumberField.Input className="w-full" />
              <NumberField.IncrementButton />
            </NumberField.Group>
            <Description>{t("console.teams.form.capacityRange")}</Description>
            <FieldError>{t("console.teams.form.capacityRange")}</FieldError>
          </NumberField>
        ) : null}
        <p className="type-small text-muted">
          {field === "headCoach"
            ? t("console.teams.changeField.headCoachNote")
            : t("console.teams.changeField.note")}
        </p>
      </OverlayForm>
    </ResourceDrawer>
  );
}
