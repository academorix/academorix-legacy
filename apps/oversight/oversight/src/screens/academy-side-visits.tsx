import type { AcademyVisit, AcademyVisits } from "@academorix/oversight-api";
import {
  useAcademyVisits,
  useAddVisitTask,
  useAskToMoveVisit,
  useConfirmVisit,
  useIntentKey,
  useSetVisitTask,
} from "@academorix/oversight-api/react";
import { Check, CircleCheck, Plus } from "@gravity-ui/icons";
import { Button, Checkbox, Description, FieldError, Input, Label, TextField } from "@heroui/react";
import { useState } from "react";

import {
  SidePerson,
  SideState,
  useAcademyLine,
  useAcademySideContext,
} from "@/components/academy-side-kit/academy-side-kit";
import { useFieldWords } from "@/components/field-kit/field-kit";
import { ChoiceCards } from "@/components/fields/fields";
import { Fact, Facts, Panel, PersonLine, QueryState } from "@/components/kit/kit";
import { EmptyState } from "@/components/kit-console/empty-state";
import { PageHeader } from "@/components/kit-console/page-header";
import { Notice } from "@/components/notice/notice";
import { OverlayCancel, OverlaySheet } from "@/components/overlay/overlay";
import { Picker } from "@/components/picker/picker";
import { InspectorAtTheDoor } from "@/components/settings/official-photo";
import { RateLimitNotice, useRetryAfter } from "@/components/retry-after/retry-after";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import { useNames } from "@/functions/names.function";
import { notify } from "@/components/notify/notify";
import { isPersonRefusal } from "@/functions/person.function";

/*
 * The academy's side: an inspection visit, before the day and on it (design canvas, board
 * AcInspectionVisit). The academy is told five working days before, with the checklist: what the
 * pack already answers from its records and what it must show; it confirms the visit, asks to
 * move it, and gives its team tasks to prepare. On the day it sees what the inspector is working
 * through. An unannounced visit is not on the schedule: it shows only once the inspector is on
 * site. A closure day the academy marked shows beside a visit that falls on it, with the days
 * both are free. Nothing about a child is on the checklist.
 */

function MoveSheet({ visit, onClose }: { visit: AcademyVisit; onClose: () => void }) {
  const { t } = useI18n();
  const { date } = useFmt();
  const move = useAskToMoveVisit();
  // A refusal that named a wait is counted down and the action waits for it.
  const wait = useRetryAfter(move.error);
  // One intent per open sheet: a retry after a lost answer replays the first attempt.
  const intent = useIntentKey();
  const days = visit.closure?.freeDays ?? [];
  const [chosen, setChosen] = useState<string>(days[0] ?? "none");
  const authority = useAcademySideContext().authority.shortName;
  return (
    <OverlaySheet
      footer={
        <>
          <OverlayCancel>{t("oversight.overlay.cancel")}</OverlayCancel>
          <Button
            isDisabled={wait.waiting}
            isPending={move.isPending}
            size="sm"
            variant="primary"
            onPress={() =>
              move.mutate(
                { visitId: visit.id, date: chosen === "none" ? null : chosen },
                {
                  intentKey: intent,
                  onSuccess: () => {
                    notify.success(t("oversight.academySide.visits.move.done", { authority }));
                    onClose();
                  },
                  onError: () => notify.error(t("oversight.state.error.title")),
                },
              )
            }
          >
            {t("oversight.academySide.visits.move.send")}
          </Button>
        </>
      }
      kicker={visit.number}
      title={t("oversight.academySide.visits.move.title")}
      onClose={onClose}
    >
      <RateLimitNotice error={move.error} />
      <p className="text-sm text-muted">
        {t("oversight.academySide.visits.move.body", { authority })}
      </p>
      {days.length > 0 ? (
        <ChoiceCards
          label={t("oversight.academySide.visits.closure.free")}
          options={[
            ...days.map((d) => ({ id: d, label: date(d) })),
            { id: "none", label: t("oversight.academySide.visits.move.noDay", { authority }) },
          ]}
          value={chosen}
          onChange={setChosen}
        />
      ) : null}
    </OverlaySheet>
  );
}

function TaskSheet({
  visit,
  team,
  onClose,
}: {
  visit: AcademyVisit;
  team: AcademyVisits["team"];
  onClose: () => void;
}) {
  const { t, text } = useI18n();
  const add = useAddVisitTask();
  // A refusal that named a wait is counted down and the action waits for it.
  const wait = useRetryAfter(add.error);
  // One intent per open sheet: a retry after a lost answer replays the first attempt.
  const intent = useIntentKey();
  const [what, setWhat] = useState("");
  const [who, setWho] = useState<string | null>(null);
  const [invalid, setInvalid] = useState(false);
  const [person, setPerson] = useState(false);
  return (
    <OverlaySheet
      dirty={what !== ""}
      footer={
        <>
          <OverlayCancel>{t("oversight.overlay.cancel")}</OverlayCancel>
          <Button
            isDisabled={wait.waiting}
            isPending={add.isPending}
            size="sm"
            variant="primary"
            onPress={() => {
              setInvalid(false);
              setPerson(false);
              add.mutate(
                { visitId: visit.id, text: what, assigneeIndex: Number(who ?? 0) },
                {
                  intentKey: intent,
                  onSuccess: () => {
                    notify.success(t("oversight.academySide.visits.task.done"));
                    onClose();
                  },
                  onError: (error) => (isPersonRefusal(error) ? setPerson(true) : setInvalid(true)),
                },
              );
            }}
          >
            {t("oversight.academySide.visits.task.add")}
          </Button>
        </>
      }
      kicker={visit.number}
      title={t("oversight.academySide.visits.task.title")}
      onClose={onClose}
    >
      <RateLimitNotice error={add.error} />
      <TextField
        isRequired
        className="w-full"
        isInvalid={invalid || person}
        value={what}
        onChange={(v) => {
          setWhat(v);
          setInvalid(false);
          setPerson(false);
        }}
      >
        <Label>{t("oversight.academySide.visits.task.what")}</Label>
        <Input className="text-base sm:text-sm" maxLength={200} />
        <Description>{t("oversight.academySide.visits.task.hint")}</Description>
        <FieldError>
          {person ? t("oversight.person.refused") : t("oversight.academySide.visits.task.error")}
        </FieldError>
      </TextField>
      <Picker
        isRequired
        label={t("oversight.academySide.visits.task.who")}
        options={team.map((p, i) => ({ id: String(i), label: text(p.name) }))}
        value={who ?? "0"}
        onChange={setWho}
      />
    </OverlaySheet>
  );
}

function VisitCard({ visit, team }: { visit: AcademyVisit; team: AcademyVisits["team"] }) {
  const { t, text, td } = useI18n();
  const { date, longDate, n } = useFmt();
  const words = useFieldWords();
  const line = useAcademyLine();
  const names = useNames();
  const side = useAcademySideContext();
  const confirm = useConfirmVisit();
  const confirmKey = useIntentKey();
  const setTask = useSetVisitTask();
  // A refusal that named a wait is counted down and the action waits for it.
  const confirmWait = useRetryAfter(confirm.error);
  const taskWait = useRetryAfter(setTask.error);
  const [moving, setMoving] = useState(false);
  const [adding, setAdding] = useState(false);
  const authority = side.authority.shortName;
  const done = visit.tasks.filter((x) => x.state === "done").length;
  const tone =
    visit.phase === "arrived" ? "waiting" : visit.confirmedOn ? "done" : ("quiet" as const);

  return (
    <div className="space-y-4">
      <RateLimitNotice error={confirm.error} />
      <RateLimitNotice error={setTask.error} />
      <Panel
        aside={
          <SideState
            label={
              visit.confirmedOn
                ? t("oversight.academySide.visits.confirmed", { date: date(visit.confirmedOn) })
                : td(`oversight.academySide.visits.phase.${visit.phase}`, "")
            }
            tone={tone}
          />
        }
        title={td(`oversight.academySide.visits.title.${visit.phase}`, "", {
          kind: words.kind(visit.kind),
          branch: text(visit.branch.name),
        })}
      >
        <p className="-mt-2 mb-3 text-sm text-muted">
          {t("oversight.academySide.visits.askedBy", { authority })}
        </p>
        <Facts>
          <Fact label={t("oversight.academySide.visits.when")}>
            <span className="block">
              {t("oversight.academySide.visits.whenValue", {
                date: longDate(visit.date),
                from: visit.from,
                to: visit.to,
              })}
            </span>
            {visit.told ? (
              <span className="block text-xs text-muted">
                {t("oversight.academySide.visits.told", {
                  date: date(visit.told.on),
                  days: visit.told.workingDaysBefore,
                })}
              </span>
            ) : null}
          </Fact>
          <Fact label={t("oversight.academySide.visits.where")}>
            {text(visit.branch.name)} · {names.area(visit.branch.areaId)}
          </Fact>
          <Fact label={t("oversight.academySide.visits.inspector")}>
            <PersonLine
              detail={`${visit.inspector.office ? `${text(visit.inspector.office)} · ` : ""}${authority}`}
              person={visit.inspector}
            />
          </Fact>
          <Fact label={t("oversight.academySide.visits.meets")}>
            <span className="flex flex-col gap-1.5">
              {visit.meets.map((p) => (
                <SidePerson key={p.name.en} person={p} />
              ))}
            </span>
          </Fact>
        </Facts>
        {visit.moveAsked ? (
          <div className="mt-3">
            <Notice
              title={t("oversight.academySide.visits.move.asked", {
                date: date(visit.moveAsked.on),
                authority,
              })}
            />
          </div>
        ) : null}
        {visit.can.confirm || visit.can.askToMove ? (
          <div className="mt-4 flex flex-wrap gap-2 border-t border-separator pt-3">
            {visit.can.confirm ? (
              <Button
                isDisabled={confirmWait.waiting}
                isPending={confirm.isPending}
                size="sm"
                variant="primary"
                onPress={() =>
                  confirm.mutate(
                    { visitId: visit.id },
                    {
                      intentKey: confirmKey,
                      onSuccess: () =>
                        notify.success(t("oversight.academySide.visits.confirm.done")),
                      onError: () => notify.error(t("oversight.state.error.title")),
                    },
                  )
                }
              >
                <CircleCheck aria-hidden className="size-4" />
                {t("oversight.academySide.visits.confirm")}
              </Button>
            ) : null}
            {visit.can.askToMove ? (
              <Button size="sm" variant="secondary" onPress={() => setMoving(true)}>
                {t("oversight.academySide.visits.move")}
              </Button>
            ) : null}
          </div>
        ) : null}
      </Panel>

      {visit.closure ? (
        <Notice
          kind="warning"
          title={t("oversight.academySide.visits.closure.title", { date: date(visit.closure.to) })}
        >
          {td(`oversight.academySide.visits.closure.${visit.closure.reason}`, "", {
            branch: text(visit.branch.name),
          })}{" "}
          {t("oversight.academySide.visits.closure.free")}:{" "}
          {visit.closure.freeDays.map((d) => date(d)).join(" · ")}
        </Notice>
      ) : null}

      {visit.onSite ? (
        <Panel title={t("oversight.academySide.visits.onSite.title")}>
          <div className="space-y-3">
            <p className="text-sm">
              {t("oversight.academySide.visits.onSite.arrived", {
                time: visit.onSite.arrivedAt ?? visit.from,
                name: text(visit.inspector.name),
              })}
            </p>
            {visit.onSite.withInspector ? (
              <p className="text-sm">
                <SidePerson
                  detail={t("oversight.academySide.visits.onSite.checkedIn", {
                    time: visit.onSite.withInspector.checkedInAt ?? visit.from,
                  })}
                  person={visit.onSite.withInspector.person}
                />
              </p>
            ) : null}
            {visit.onSite.coming ? (
              <p className="text-sm">
                <SidePerson
                  detail={t("oversight.academySide.visits.onSite.coming", {
                    time: visit.onSite.coming.eta,
                  })}
                  person={visit.onSite.coming.person}
                />
              </p>
            ) : null}
            <ul className="space-y-1.5 text-sm">
              {visit.onSite.items.map((i) => (
                <li key={i.key} className="flex items-center justify-between gap-3">
                  <span>
                    {words.item(i.key)}
                    <span className="block text-xs text-muted">
                      {words.section(i.section as never)}
                    </span>
                  </span>
                  <SideState
                    label={td(`oversight.academySide.visits.onSite.${i.state}`, "")}
                    tone={i.state === "seen" ? "done" : "waiting"}
                  />
                </li>
              ))}
            </ul>
            <p className="text-xs text-muted">
              {t("oversight.academySide.visits.onSite.of", {
                shown: n(visit.onSite.items.length),
                total: n(visit.onSite.itemsToShow),
              })}
            </p>
          </div>
        </Panel>
      ) : null}

      <Panel title={t("oversight.academySide.visits.checklist.title")}>
        <p className="-mt-2 mb-3 text-sm text-muted">
          {t("oversight.academySide.visits.checklist.line", {
            items: n(visit.checklist.items),
            records: n(visit.checklist.fromRecords),
            show: n(visit.checklist.toShow),
          })}
        </p>
        <ul className="divide-y divide-separator text-sm">
          {visit.checklist.sections.map((s) => (
            <li key={s.key} className="flex items-center justify-between gap-3 py-2">
              <span>{words.section(s.key as never)}</span>
              <span className="flex items-center gap-2 text-muted">
                {s.needsYou > 0 ? (
                  <SideState
                    label={t("oversight.academySide.visits.checklist.needsYou", {
                      count: s.needsYou,
                    })}
                    tone="problem"
                  />
                ) : null}
                {t("oversight.academySide.visits.checklist.onFile", {
                  onFile: n(s.onFile),
                  of: n(s.of),
                })}
              </span>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-xs text-muted">
          {t("oversight.academySide.visits.checklist.note")}
        </p>
      </Panel>

      <Panel
        aside={
          <Button size="sm" variant="secondary" onPress={() => setAdding(true)}>
            <Plus aria-hidden className="size-4" />
            {t("oversight.academySide.visits.task.add")}
          </Button>
        }
        title={t("oversight.academySide.visits.prepare", {
          done: n(done),
          total: n(visit.tasks.length),
        })}
      >
        {visit.tasks.length === 0 ? (
          <p className="text-sm text-muted">{t("oversight.academySide.visits.noTasks")}</p>
        ) : (
          <ul className="divide-y divide-separator">
            {visit.tasks.map((task) => (
              <li key={task.id} className="flex items-start justify-between gap-3 py-2.5">
                <Checkbox
                  isDisabled={taskWait.waiting}
                  isSelected={task.state === "done"}
                  onChange={(on: boolean) =>
                    setTask.mutate(
                      { visitId: visit.id, taskId: task.id, done: on },
                      { onError: () => notify.error(t("oversight.state.error.title")) },
                    )
                  }
                >
                  <Checkbox.Content>
                    <Checkbox.Control>
                      <Checkbox.Indicator />
                    </Checkbox.Control>
                    <Label className="block text-sm font-medium">
                      {task.line ? line(task.line) : task.text}
                    </Label>
                  </Checkbox.Content>
                </Checkbox>
                <SidePerson person={task.assignee} />
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <Panel title={t("oversight.academySide.visits.real.title")}>
        <InspectorAtTheDoor visitId={visit.id} />
        <p className="mt-3 text-sm">
          {t("oversight.academySide.visits.real.body", {
            name: text(visit.inspector.name),
            authority,
          })}
        </p>
        <Facts>
          <Fact label={t("oversight.academySide.visits.real.number")}>
            <bdi className="font-mono" dir="ltr">
              {visit.number}
            </bdi>
          </Fact>
          {visit.verify.phone ? (
            <Fact label={t("oversight.academySide.visits.real.call", { authority })}>
              <bdi dir="ltr">{visit.verify.phone}</bdi>
            </Fact>
          ) : null}
        </Facts>
        <p className="mt-2 flex items-center gap-1.5 text-xs text-muted">
          <Check aria-hidden className="size-3.5" />
          {t("oversight.academySide.visits.real.noRecord", { authority })}
        </p>
      </Panel>

      {moving ? <MoveSheet visit={visit} onClose={() => setMoving(false)} /> : null}
      {adding ? <TaskSheet team={team} visit={visit} onClose={() => setAdding(false)} /> : null}
    </div>
  );
}

export function AcademySideVisitsScreen() {
  const { t } = useI18n();
  const visits = useAcademyVisits();
  return (
    <div className="space-y-5">
      <PageHeader
        description={t("oversight.academySide.visits.description")}
        title={t("oversight.academySide.nav.visits")}
      />
      <QueryState query={visits} rows={8}>
        {(data) =>
          data.visits.length === 0 ? (
            <EmptyState
              title={t("oversight.academySide.visits.empty.title")}
              why={t("oversight.academySide.visits.empty.why")}
            />
          ) : (
            <div className="space-y-8">
              {data.visits.map((v) => (
                <VisitCard key={v.id} team={data.team} visit={v} />
              ))}
            </div>
          )
        }
      </QueryState>
    </div>
  );
}
