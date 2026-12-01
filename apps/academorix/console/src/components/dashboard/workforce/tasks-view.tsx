import type { WorkforceShift, WorkforceTask } from "@academorix/api";
import {
  useCompleteWorkforceTaskMutation,
  useCreateWorkforceTaskMutation,
  useReopenWorkforceTaskMutation,
  useWorkforceShifts,
  useWorkforceTasks,
} from "@academorix/api/react";
import { Plus } from "@gravity-ui/icons";
import { Button, Checkbox, Input, Label, TextField } from "@heroui/react";
import { useMemo, useState } from "react";
import { useSearchParams } from "react-router";

import { notify } from "@/components/platform/notify";
import { PageState } from "@/components/platform/page-states";
import { useT } from "@/components/i18n/i18n";

import { academyToday, formatDate } from "../datetime";
import { OverlayForm, OverlaySheet, ResourceDrawer, useOverlayLayer } from "../drawer";
import { PageShell } from "../layout";
import { EntityCombobox, EnumCombobox } from "../pickers";
import {
  addDays,
  isIsoDate,
  shiftLine,
  today,
  useCanManageWorkforce,
  useStaffNames,
  useStaffOptions,
  useVenueNames,
} from "./kit";

/*
 * Workforce → Tasks today (`/workforce/tasks`, R1-113 `TasksToday`): the duty tasks due on one day
 * (`?on=YYYY-MM-DD`, default today in the academy's zone), on shifts and given to people. Ticking a
 * task is the server's whose-task rule (its person, whoever is on its shift, or a manager in reach);
 * a refusal comes back as a toast. A manager adds a task on one of the day's shifts or for a person.
 */

const ADD_FORM = "workforce-add-task";

export function WorkforceTasksView() {
  const t = useT();
  const [params, setParams] = useSearchParams();
  const asked = params.get("on");
  const on = isIsoDate(asked) ? asked : today();
  const canManage = useCanManageWorkforce();
  const [adding, setAdding] = useState(false);
  const tasks = useWorkforceTasks({ from: on, to: on, limit: 100 });
  // The day in the academy's zone sits inside these instants; `dayShifts` keeps its own.
  const shifts = useWorkforceShifts({
    from: `${addDays(on, -1)}T12:00:00Z`,
    to: `${addDays(on, 1)}T12:00:00Z`,
    limit: 100,
  });
  const names = useStaffNames();
  const venues = useVenueNames();
  const shiftById = useMemo(
    () => new Map((shifts.data?.items ?? []).map((s) => [s.id, s])),
    [shifts.data],
  );
  const dayShifts = useMemo(
    () => (shifts.data?.items ?? []).filter((s) => academyToday(new Date(s.startsAt)) === on),
    [shifts.data, on],
  );
  const live = (tasks.data?.items ?? []).filter((x) => x.state !== "cancelled");
  const onShifts = live.filter((x) => x.shiftId !== null);
  const forPeople = live.filter((x) => x.shiftId === null);
  const done = live.filter((x) => x.state === "done").length;

  return (
    <PageShell
      actions={
        canManage ? (
          <Button variant="primary" onPress={() => setAdding(true)}>
            <Plus aria-hidden className="size-4" />
            {t("console.workforce.tasks.add")}
          </Button>
        ) : null
      }
      description={t("console.workforce.tasks.hint")}
      title={t("console.workforce.tasks.title")}
      variant="list"
    >
      <div className="space-y-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <TextField
            className="w-48"
            type="date"
            value={on}
            onChange={(v) =>
              setParams(
                (p) => {
                  const out = new URLSearchParams(p);
                  if (isIsoDate(v) && v !== today()) out.set("on", v);
                  else out.delete("on");
                  return out;
                },
                { replace: true },
              )
            }
          >
            <Label>{t("console.workforce.day")}</Label>
            <Input />
          </TextField>
          {tasks.data ? (
            <p className="type-small type-data text-muted" role="status">
              {t("console.workforce.tasks.progress", { done, total: live.length })}
            </p>
          ) : null}
        </div>
        <PageState
          count={tasks.data ? live.length : undefined}
          empty={{
            title: t("console.workforce.tasks.empty"),
            why: t("console.workforce.tasks.emptyHint", { date: formatDate(on) }),
          }}
          error={tasks.error}
          isPending={tasks.isPending}
          label={t("console.workforce.tasks.loading")}
          rows={4}
          onRetry={() => void tasks.refetch()}
        >
          <div className="space-y-6">
            {onShifts.length ? (
              <TaskGroup
                names={names}
                shiftById={shiftById}
                tasks={onShifts}
                title={t("console.workforce.tasks.onShifts")}
                venues={venues.names}
              />
            ) : null}
            {forPeople.length ? (
              <TaskGroup
                names={names}
                shiftById={shiftById}
                tasks={forPeople}
                title={t("console.workforce.tasks.forPeople")}
                venues={venues.names}
              />
            ) : null}
          </div>
        </PageState>
      </div>
      <OverlaySheet
        ariaLabel={t("console.workforce.tasks.addTitle")}
        isOpen={adding}
        size="md"
        onOpenChange={setAdding}
      >
        {adding ? <AddTask on={on} shifts={dayShifts} venues={venues.names} /> : null}
      </OverlaySheet>
    </PageShell>
  );
}

function TaskGroup({
  title,
  tasks,
  names,
  shiftById,
  venues,
}: {
  title: string;
  tasks: readonly WorkforceTask[];
  names: ReadonlyMap<string, string>;
  shiftById: ReadonlyMap<string, WorkforceShift>;
  venues: ReadonlyMap<string, string>;
}) {
  return (
    <section className="space-y-2">
      <h2 className="type-label text-muted">{title}</h2>
      <ul className="divide-y divide-separator rounded-surface border border-separator bg-surface">
        {tasks.map((task) => (
          <TaskRow
            key={task.id}
            names={names}
            shift={task.shiftId ? (shiftById.get(task.shiftId) ?? null) : null}
            task={task}
            venues={venues}
          />
        ))}
      </ul>
    </section>
  );
}

/** One task: the tick, its words, whose it is and, when done, who ticked it. */
export function TaskRow({
  task,
  shift,
  names,
  venues,
}: {
  task: WorkforceTask;
  shift: WorkforceShift | null;
  names: ReadonlyMap<string, string>;
  venues: ReadonlyMap<string, string>;
}) {
  const t = useT();
  const complete = useCompleteWorkforceTaskMutation();
  const reopen = useReopenWorkforceTaskMutation();
  const busy = complete.isPending || reopen.isPending;
  const isDone = task.state === "done";
  const who = task.staffId
    ? (names.get(task.staffId) ?? t("console.workforce.someone"))
    : t("console.workforce.tasks.whoeverOnShift");
  const toggle = (next: boolean) => {
    const write = next ? complete : reopen;
    write.mutate(
      { id: task.id },
      {
        onSuccess: () =>
          notify.success(
            next ? t("console.workforce.tasks.ticked") : t("console.workforce.tasks.unticked"),
          ),
        onError: (e) => notify.apiError(e),
      },
    );
  };
  return (
    <li className="flex items-start gap-3 px-3 py-3">
      <Checkbox
        aria-label={
          isDone
            ? t("console.workforce.tasks.untickA11y", { title: task.title })
            : t("console.workforce.tasks.tickA11y", { title: task.title })
        }
        isDisabled={busy}
        isSelected={isDone}
        onChange={toggle}
      >
        <Checkbox.Content>
          <Checkbox.Control>
            <Checkbox.Indicator />
          </Checkbox.Control>
        </Checkbox.Content>
      </Checkbox>
      <div className="min-w-0 flex-1 space-y-0.5">
        <p className={isDone ? "type-body text-muted line-through" : "type-body"}>{task.title}</p>
        <p className="type-small text-muted">
          {shift ? `${who} · ${shiftLine(shift, venues)}` : who}
        </p>
        {isDone && task.doneBy ? (
          <p className="type-small text-muted">
            {t("console.workforce.tasks.doneBy", {
              name: names.get(task.doneBy) ?? t("console.workforce.someone"),
            })}
          </p>
        ) : null}
      </div>
      <span className="type-small text-muted">
        {isDone ? t("console.workforce.state.done") : t("console.workforce.state.open")}
      </span>
    </li>
  );
}

type Target = "shift" | "person";

function AddTask({
  on,
  shifts,
  venues,
}: {
  on: string;
  shifts: readonly WorkforceShift[];
  venues: ReadonlyMap<string, string>;
}) {
  const t = useT();
  const layer = useOverlayLayer();
  const create = useCreateWorkforceTaskMutation();
  const people = useStaffOptions();
  const [target, setTarget] = useState<Target>(shifts.length ? "shift" : "person");
  const [shiftId, setShiftId] = useState<string | null>(null);
  const [staffId, setStaffId] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [dueOn, setDueOn] = useState(on);
  // The moment the drawer opened: a shift that has ended by then can't take a task.
  const [openedAt] = useState(() => Date.now());
  const live = shifts.filter((s) => s.status !== "cancelled" && Date.parse(s.endsAt) > openedAt);
  const ready =
    title.trim().length > 0 &&
    (target === "shift" ? shiftId !== null : staffId !== null && isIsoDate(dueOn));

  const save = () => {
    if (!ready) return;
    create.mutate(
      target === "shift"
        ? { shiftId, staffId, title: title.trim() }
        : { staffId, title: title.trim(), dueOn },
      {
        onSuccess: () => {
          notify.success(t("console.workforce.tasks.added"));
          layer.forceClose();
        },
        onError: (e) => notify.apiError(e),
      },
    );
  };

  return (
    <ResourceDrawer
      primary={{
        label: t("console.workforce.tasks.addSave"),
        form: ADD_FORM,
        isPending: create.isPending,
        isDisabled: !ready || create.isPending,
      }}
      title={t("console.workforce.tasks.addTitle")}
    >
      <OverlayForm
        className="space-y-4"
        id={ADD_FORM}
        isDirty={title.length > 0 || shiftId !== null || staffId !== null}
        onSubmit={save}
      >
        <TextField isRequired className="w-full" maxLength={120} value={title} onChange={setTitle}>
          <Label>{t("console.workforce.tasks.field.title")}</Label>
          <Input className="w-full" placeholder={t("console.workforce.tasks.field.titleHint")} />
        </TextField>
        <EnumCombobox
          clearable={false}
          label={t("console.workforce.tasks.field.target")}
          options={[
            { id: "shift", label: t("console.workforce.tasks.target.shift") },
            { id: "person", label: t("console.workforce.tasks.target.person") },
          ]}
          value={target}
          onChange={(v) => setTarget(v === "person" ? "person" : "shift")}
        />
        {target === "shift" ? (
          <EntityCombobox
            isRequired
            emptyLabel={t("console.workforce.tasks.noShifts")}
            label={t("console.workforce.tasks.field.shift")}
            options={live.map((s) => ({ id: s.id, label: shiftLine(s, venues) }))}
            value={shiftId}
            onChange={setShiftId}
          />
        ) : null}
        <EntityCombobox
          isLoading={people.isLoading}
          isRequired={target === "person"}
          label={
            target === "shift"
              ? t("console.workforce.tasks.field.personOptional")
              : t("console.workforce.tasks.field.person")
          }
          options={people.options}
          value={staffId}
          onChange={setStaffId}
        />
        {target === "person" ? (
          <TextField isRequired className="w-full" type="date" value={dueOn} onChange={setDueOn}>
            <Label>{t("console.workforce.tasks.field.dueOn")}</Label>
            <Input className="w-full" />
          </TextField>
        ) : (
          <p className="type-small text-muted">{t("console.workforce.tasks.shiftDueNote")}</p>
        )}
      </OverlayForm>
    </ResourceDrawer>
  );
}
