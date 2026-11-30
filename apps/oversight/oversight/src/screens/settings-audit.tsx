import type {
  AuditAccess,
  AuditEntry,
  AuditKind,
  OversightSession,
} from "@academorix/oversight-api";
import { isApiError } from "@academorix/oversight-api";
import {
  useAuditOptions,
  useIntentKey,
  useRecordAuditExport,
  useSetAuditAccessEnd,
} from "@academorix/oversight-api/react";
import { ArrowDownToSquare, ChevronDown, Gear, Lock, Magnifier } from "@gravity-ui/icons";
import { Button, Chip, Input, Label, TextField } from "@heroui/react";
import { clsx } from "clsx";
import { useEffect, useMemo, useState } from "react";

import { SummaryTable, type SummaryColumn } from "@/components/kit-console/summary-table";
import { CountedText, DayField } from "@/components/fields/fields";
import { PersonAvatar, PersonLine, QueryState } from "@/components/kit/kit";
import { EmptyState } from "@/components/kit-console/empty-state";
import { ALL, Filters, type ResourceFilter } from "@/components/kit-console/filters";
import { IconButton } from "@/components/kit-console/icon-button";
import { LoadMoreFoot, PageSizePicker } from "@/components/kit-console/load-more-foot";
import { useCursorList } from "@/components/kit-console/use-cursor-list";
import { Notice } from "@/components/notice/notice";
import { OverlayCancel, OverlayConfirm } from "@/components/overlay/overlay";
import { RateLimitNotice, useRetryAfter } from "@/components/retry-after/retry-after";
import { useAdminText } from "@/components/settings/audit-text";
import {
  Block,
  Field,
  Ltr,
  SettingsPage,
  StateChip,
  SubSheet,
  useFail,
  useRoleName,
  useSettingsStack,
} from "@/components/settings/parts";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import { notify } from "@/components/notify/notify";
import { isPersonRefusal } from "@/functions/person.function";

/*
 * Settings: the audit log (design canvas, boards CcAudit and CcAuditor). Every opening, request,
 * approval, decision, export and enforcement step, newest first, read only for everyone. A
 * masked value arrives masked and a hidden academy arrives hidden: the screen prints what the
 * server sent. An export is recorded and is itself a line.
 */

const AUDIT_TABLE = "settings-audit";

function ExportSheet({ range }: { range: { from: string; to: string } }) {
  const { t } = useI18n();
  const { n, date } = useFmt();
  const { hide } = useSettingsStack();
  const record = useRecordAuditExport();
  const wait = useRetryAfter(record.error);
  // One intent per open form: a retry after a lost answer replays the first attempt.
  const intent = useIntentKey();
  const fail = useFail("oversight.audit.error.");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [reason, setReason] = useState("");
  const [errors, setErrors] = useState<readonly string[]>([]);
  const [person, setPerson] = useState(false);

  const save = () => {
    setErrors([]);
    setPerson(false);
    record.mutate(
      { from, to, format: "csv", reason },
      {
        intentKey: intent,
        onSuccess: (line) => {
          notify.success(t("oversight.audit.export.done", { reference: line.reference ?? "" }));
          hide();
        },
        onError: (error) => {
          if (isPersonRefusal(error)) setPerson(true);
          else if (isApiError(error, "invalid_argument") && error.details.length)
            setErrors(error.details.map((d) => d.field));
          else fail(error);
        },
      },
    );
  };

  return (
    <SubSheet
      dirty={from !== "" || to !== "" || reason !== ""}
      footer={
        <>
          <OverlayCancel>{t("oversight.overlay.cancel")}</OverlayCancel>
          <Button
            isDisabled={wait.waiting}
            isPending={record.isPending}
            size="sm"
            variant="primary"
            onPress={save}
          >
            <ArrowDownToSquare aria-hidden className="size-4" />
            {t("oversight.audit.export.save")}
          </Button>
        </>
      }
      kicker={t("oversight.settings.nav.audit")}
      title={t("oversight.audit.export.title")}
    >
      <RateLimitNotice error={record.error} />
      <Notice title={t("oversight.audit.export.note")}>
        {t("oversight.audit.export.holds", { from: date(range.from), to: date(range.to) })}
      </Notice>
      <div className="grid gap-3 sm:grid-cols-2">
        <DayField
          isRequired
          errorMessage={errors.includes("from") ? t("oversight.audit.export.fromError") : undefined}
          label={t("oversight.audit.export.from")}
          onChange={setFrom}
        />
        <DayField
          isRequired
          errorMessage={errors.includes("to") ? t("oversight.audit.export.toError") : undefined}
          label={t("oversight.audit.export.to")}
          onChange={setTo}
        />
      </div>
      <Field label={t("oversight.audit.export.format")}>
        <Ltr>CSV</Ltr>
      </Field>
      <CountedText
        isRequired
        counter={t("oversight.access.delegate.reasonCounter", {
          count: n(reason.length),
          max: n(200),
        })}
        description={t("oversight.audit.export.reasonHint")}
        errorMessage={
          person
            ? t("oversight.person.refused")
            : errors.includes("reason")
              ? t("oversight.audit.export.reasonError")
              : undefined
        }
        label={t("oversight.audit.export.reason")}
        max={200}
        rows={2}
        value={reason}
        onChange={(v) => {
          setReason(v);
          setPerson(false);
        }}
      />
    </SubSheet>
  );
}

function EndDateSheet({ access }: { access: AuditAccess }) {
  const { t, text } = useI18n();
  const { date } = useFmt();
  const { hide } = useSettingsStack();
  const change = useSetAuditAccessEnd();
  const wait = useRetryAfter(change.error);
  const intent = useIntentKey();
  const fail = useFail("oversight.audit.error.");
  const [until, setUntil] = useState("");
  const [invalid, setInvalid] = useState(false);
  return (
    <SubSheet
      dirty={until !== ""}
      footer={
        <>
          <OverlayCancel>{t("oversight.overlay.cancel")}</OverlayCancel>
          <Button
            isDisabled={wait.waiting}
            isPending={change.isPending}
            size="sm"
            variant="primary"
            onPress={() => {
              setInvalid(false);
              change.mutate(
                { until },
                {
                  intentKey: intent,
                  onSuccess: (a) => {
                    notify.success(t("oversight.audit.access.changed", { date: date(a.to) }));
                    hide();
                  },
                  onError: (error) =>
                    isApiError(error, "invalid_argument") ? setInvalid(true) : fail(error),
                },
              );
            }}
          >
            {t("oversight.audit.access.save")}
          </Button>
        </>
      }
      kicker={text(access.auditor.name)}
      title={t("oversight.audit.access.change")}
    >
      <RateLimitNotice error={change.error} />
      <p className="text-sm text-muted">
        {t("oversight.audit.access.now", { from: date(access.from), to: date(access.to) })}
      </p>
      <DayField
        isRequired
        description={t("oversight.audit.access.endHint")}
        errorMessage={invalid ? t("oversight.audit.access.endError") : undefined}
        label={t("oversight.audit.access.end")}
        onChange={setUntil}
      />
    </SubSheet>
  );
}

function AccessPanel({ access }: { access: AuditAccess }) {
  const { t, text } = useI18n();
  const { n, date, day } = useFmt();
  const stack = useSettingsStack();
  const end = useSetAuditAccessEnd();
  const wait = useRetryAfter(end.error);
  const endKey = useIntentKey();
  const fail = useFail("oversight.audit.error.");
  const [asking, setAsking] = useState(false);
  return (
    <Block
      aside={
        access.ended ? (
          <StateChip label={t("oversight.audit.access.ended")} tone="off" />
        ) : (
          <StateChip label={t("oversight.audit.access.readOnly")} tone="done" />
        )
      }
      title={t("oversight.audit.access.title")}
    >
      <RateLimitNotice error={end.error} />
      <div className="flex flex-wrap items-center justify-between gap-4">
        <PersonLine person={access.auditor} size="md" />
        <dl className="flex flex-wrap gap-x-8 gap-y-2">
          <Field label={t("oversight.audit.access.window")}>
            {t("oversight.access.range", { from: day(access.from), to: date(access.to) })}
          </Field>
          <Field label={t("oversight.audit.access.reads")}>
            {t("oversight.audit.access.readsValue", { n: n(access.reads) })}
          </Field>
          <Field label={t("oversight.audit.access.grantedBy")}>
            {t("oversight.audit.access.grantedByValue", {
              by: text(access.grantedBy.name),
              approved: text(access.approvedBy.name),
            })}
          </Field>
        </dl>
        {access.ended ? null : (
          <span className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="secondary"
              onPress={() => stack.show(<EndDateSheet access={access} />)}
            >
              {t("oversight.audit.access.change")}
            </Button>
            <Button
              isDisabled={wait.waiting}
              size="sm"
              variant="danger-soft"
              onPress={() => setAsking(true)}
            >
              {t("oversight.audit.access.endNow")}
            </Button>
          </span>
        )}
      </div>
      <OverlayConfirm
        body={t("oversight.audit.access.endBody", { name: text(access.auditor.name) })}
        confirmLabel={t("oversight.audit.access.endNow")}
        isOpen={asking}
        isPending={end.isPending}
        title={t("oversight.audit.access.endTitle")}
        tone="danger"
        onCancel={() => setAsking(false)}
        onConfirm={() =>
          end.mutate(
            {},
            {
              intentKey: endKey,
              onSuccess: () => {
                notify.success(t("oversight.audit.access.endDone"));
                setAsking(false);
              },
              onError: (error) => {
                setAsking(false);
                fail(error);
              },
            },
          )
        }
      />
    </Block>
  );
}

type AuditChange = NonNullable<AuditEntry["changes"]>[number];

/*
 * The change table's cells that draw markup are components of their own, defined once here (a component
 * defined inside a screen is a new component on every render). Each cell reads its words where it is drawn.
 */

function ChangeBeforeCell({ change }: { change: AuditChange }) {
  const { t } = useI18n();
  const words = useAdminText("oversight.audit.text.");
  return (
    <span className="text-muted">
      {change.before ? words(change.before) : t("oversight.audit.entry.notSet")}
    </span>
  );
}
const changeBeforeOf = (c: AuditChange) => <ChangeBeforeCell change={c} />;

function ChangeAfterCell({ change }: { change: AuditChange }) {
  const { t } = useI18n();
  const words = useAdminText("oversight.audit.text.");
  return (
    <span className="font-medium">
      {change.after ? words(change.after) : t("oversight.audit.entry.notSet")}
    </span>
  );
}
const changeAfterOf = (c: AuditChange) => <ChangeAfterCell change={c} />;

function Entry({ entry }: { entry: AuditEntry }) {
  const { t, text } = useI18n();
  const { time } = useFmt();
  const roleName = useRoleName();
  const words = useAdminText("oversight.audit.text.");
  const [isOpen, setOpen] = useState(false);
  const changeColumns: SummaryColumn<AuditChange>[] = [
    { id: "field", header: t("oversight.audit.entry.field"), cell: (c) => words(c.field) },
    {
      id: "before",
      header: t("oversight.audit.entry.before"),
      cell: changeBeforeOf,
    },
    {
      id: "after",
      header: t("oversight.audit.entry.after"),
      cell: changeAfterOf,
    },
  ];
  const who =
    entry.actor.kind === "official" ? (
      <span className="flex min-w-0 items-center gap-2">
        <PersonAvatar person={entry.actor.official} size="sm" />
        <span className="min-w-0 leading-tight">
          <span className="block truncate font-medium">{text(entry.actor.official.name)}</span>
          <span className="block truncate text-xs text-muted">{roleName(entry.actor.role)}</span>
        </span>
      </span>
    ) : entry.actor.kind === "academy" ? (
      <span className="min-w-0 leading-tight">
        <span className="block truncate font-medium">{text(entry.actor.name)}</span>
        <span className="block truncate text-xs text-muted">
          {t("oversight.audit.actor.owner", { academy: text(entry.actor.academy.name) })}
        </span>
      </span>
    ) : (
      <span className="flex items-center gap-2 font-medium">
        <Gear aria-hidden className="size-4 text-muted" />
        {t("oversight.audit.actor.system")}
      </span>
    );
  const where =
    entry.academy === null ? (
      <span className="text-muted">{t("oversight.audit.academy.none")}</span>
    ) : entry.academy.kind === "one" ? (
      text(entry.academy.academy.name)
    ) : entry.academy.kind === "all" ? (
      t("oversight.audit.academy.all")
    ) : (
      <span className="inline-flex items-center gap-1 text-muted">
        <Lock aria-hidden className="size-3.5" />
        {t("oversight.audit.academy.hidden")}
      </span>
    );
  const name = t("oversight.audit.entry.open", { reference: entry.id });

  return (
    <li className="border-t border-separator py-2.5 first:border-t-0">
      <div className="grid grid-cols-[3.25rem_minmax(0,1fr)_auto] items-start gap-x-3 gap-y-1 text-sm lg:grid-cols-[3.25rem_minmax(0,11rem)_7.5rem_minmax(0,1fr)_minmax(0,10rem)_minmax(0,9rem)_auto]">
        <span className="pt-0.5 text-muted tabular-nums" dir="ltr">
          {time(entry.at)}
        </span>
        <span className="min-w-0">{who}</span>
        <span className="col-start-3 row-start-1 lg:col-start-7">
          <IconButton
            aria-expanded={isOpen}
            label={isOpen ? t("oversight.audit.entry.close", { reference: entry.id }) : name}
            onPress={() => setOpen((v) => !v)}
          >
            <ChevronDown
              aria-hidden
              className={clsx("size-4 transition-transform", isOpen && "rotate-180")}
            />
          </IconButton>
        </span>
        <span className="col-span-2 col-start-2 lg:col-span-1 lg:col-start-3 lg:row-start-1">
          <Chip size="sm" variant="soft">
            <Chip.Label>{t(`oversight.audit.kind.${entry.kind}`)}</Chip.Label>
          </Chip>
        </span>
        <span className="col-span-2 col-start-2 min-w-0 lg:col-span-1 lg:col-start-4 lg:row-start-1">
          <span className="block">{words(entry.what)}</span>
          {entry.detail ? (
            <span className="block text-xs text-muted">{words(entry.detail)}</span>
          ) : null}
        </span>
        <span className="col-span-2 col-start-2 min-w-0 lg:col-span-1 lg:col-start-5 lg:row-start-1">
          {where}
        </span>
        <span className="col-span-2 col-start-2 min-w-0 text-xs lg:col-span-1 lg:col-start-6 lg:row-start-1 lg:pt-0.5">
          {entry.reference ? (
            <Ltr>{entry.reference}</Ltr>
          ) : entry.academy?.kind === "hidden" ? (
            <span className="text-muted">{t("oversight.audit.academy.hidden")}</span>
          ) : null}
        </span>
      </div>
      {isOpen ? (
        <div className="mt-2 ms-[4rem] space-y-2 rounded-control bg-surface-secondary p-3 text-sm">
          {entry.changes?.length ? (
            <SummaryTable
              caption={t("oversight.audit.entry.changes")}
              columns={changeColumns}
              getRowId={(c) => c.field.key}
              minWidth={360}
              rows={entry.changes}
            />
          ) : null}
          <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted">
            <Ltr>{entry.id}</Ltr>
            <span className="inline-flex items-center gap-1">
              <Lock aria-hidden className="size-3" />
              {t("oversight.audit.entry.neverEdited")}
            </span>
          </p>
        </div>
      ) : null}
    </li>
  );
}

export function AuditSection({ session }: { session: OversightSession }) {
  const { t, text } = useI18n();
  const { n, longDate, day } = useFmt();
  const roleName = useRoleName();
  const stack = useSettingsStack();
  // What is typed searches after a short pause (a request a letter would be a flood).
  const [typed, setTyped] = useState("");
  const [q, setQ] = useState("");
  useEffect(() => {
    const searched = typed.trim();
    if (searched === q) return;
    const timer = setTimeout(() => setQ(searched), 250);
    return () => clearTimeout(timer);
  }, [typed, q]);
  const [kind, setKind] = useState(ALL);
  const [official, setOfficial] = useState(ALL);
  const [academy, setAcademy] = useState(ALL);
  const [on, setOn] = useState(ALL);
  const clearAll = () => {
    setTyped("");
    setQ("");
    setKind(ALL);
    setOfficial(ALL);
    setAcademy(ALL);
    setOn(ALL);
  };
  const options = useAuditOptions();
  const query = useMemo(
    () => ({
      ...(q ? { q } : {}),
      ...(kind !== ALL ? { kind: kind as AuditKind } : {}),
      ...(official !== ALL ? { officialId: official } : {}),
      ...(academy !== ALL ? { academyId: academy } : {}),
      ...(on !== ALL ? { from: on, to: on } : {}),
    }),
    [q, kind, official, academy, on],
  );
  // A changed filter or word is another query: the log starts over at its newest entries.
  const { state: entries, paging } = useCursorList("audit", "listAuditEntries", query, {
    tableId: AUDIT_TABLE,
    getId: (e) => e.id,
  });

  return (
    <QueryState query={options} rows={10}>
      {(opts) => {
        // The days the log holds lines for, newest first.
        const days: string[] = [];
        for (
          let d = opts.range.to;
          d >= opts.range.from && days.length < 31;
          d = new Date(Date.parse(`${d}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10)
        )
          days.push(d);
        const filters: ResourceFilter[] = [
          {
            id: "kind",
            label: t("oversight.audit.filter.kind"),
            allLabel: t("oversight.audit.filter.allKinds"),
            options: opts.kinds.map((k) => ({ id: k, label: t(`oversight.audit.kind.${k}`) })),
            value: kind,
            onChange: setKind,
          },
          {
            id: "official",
            label: t("oversight.audit.filter.official"),
            allLabel: t("oversight.audit.filter.anyone"),
            options: opts.officials.map((o) => ({
              id: o.official.id,
              label: `${text(o.official.name)} · ${roleName(o.role)}`,
            })),
            value: official,
            onChange: setOfficial,
          },
          {
            id: "academy",
            label: t("oversight.audit.filter.academy"),
            allLabel: t("oversight.audit.academy.all"),
            options: opts.academies.map((a) => ({ id: a.id, label: text(a.name) })),
            value: academy,
            onChange: setAcademy,
          },
          {
            id: "day",
            label: t("oversight.audit.filter.day"),
            allLabel: t("oversight.audit.filter.allDays", {
              from: day(opts.range.from),
              to: day(opts.range.to),
            }),
            options: days.map((d) => ({ id: d, label: longDate(d) })),
            value: on,
            onChange: setOn,
          },
        ];
        return (
          <SettingsPage
            wide
            actions={
              opts.can.export ? (
                <Button
                  size="sm"
                  variant="secondary"
                  onPress={() => stack.show(<ExportSheet range={opts.range} />)}
                >
                  <ArrowDownToSquare aria-hidden className="size-4" />
                  {t("oversight.audit.export.title")}
                </Button>
              ) : null
            }
            description={t("oversight.audit.description", {
              authority: text(session.authority.name),
            })}
            title={t("oversight.settings.nav.audit")}
          >
            <Notice title={t("oversight.audit.readOnly.title")}>
              {t("oversight.audit.readOnly.body")}
            </Notice>
            {opts.access ? <AccessPanel access={opts.access} /> : null}
            <Block
              aside={
                paging.total !== undefined ? (
                  <span className="text-sm text-muted">{n(paging.total)}</span>
                ) : null
              }
              title={t("oversight.audit.entries")}
            >
              <div className="flex flex-wrap items-center gap-2">
                <TextField
                  aria-label={t("oversight.audit.search")}
                  className="min-w-56 flex-1 sm:max-w-80"
                  value={typed}
                  onChange={setTyped}
                >
                  <Label className="sr-only">{t("oversight.audit.search")}</Label>
                  <div className="relative">
                    <Magnifier
                      aria-hidden
                      className="pointer-events-none absolute inset-s-2.5 top-1/2 size-4 -translate-y-1/2 text-muted"
                    />
                    <Input
                      className="w-full ps-8 text-base sm:text-sm"
                      placeholder={t("oversight.audit.search")}
                    />
                  </div>
                </TextField>
                <Filters filters={filters} onClearAll={clearAll} />
              </div>
              <QueryState query={entries} rows={8}>
                {(rows) => {
                  if (rows.length === 0)
                    return (
                      <EmptyState
                        action={
                          q || kind !== ALL || official !== ALL || academy !== ALL || on !== ALL ? (
                            <Button size="sm" variant="secondary" onPress={clearAll}>
                              {t("oversight.kit.table.clearFilters")}
                            </Button>
                          ) : undefined
                        }
                        title={t("oversight.audit.empty.title")}
                        why={t("oversight.audit.empty.why")}
                      />
                    );
                  const groups: { day: string; items: AuditEntry[] }[] = [];
                  for (const e of rows) {
                    const d = e.at.slice(0, 10);
                    const last = groups[groups.length - 1];
                    if (last && last.day === d) last.items.push(e);
                    else groups.push({ day: d, items: [e] });
                  }
                  return (
                    <div className="space-y-4">
                      {groups.map((g) => (
                        <section key={g.day} aria-label={longDate(g.day)}>
                          <h4 className="text-xs font-semibold text-muted">{longDate(g.day)}</h4>
                          <ul>
                            {g.items.map((e) => (
                              <Entry key={e.id} entry={e} />
                            ))}
                          </ul>
                        </section>
                      ))}
                      <LoadMoreFoot
                        bare
                        extra={<PageSizePicker paging={paging} />}
                        loadLabel={t("oversight.audit.older")}
                        paging={paging}
                        summary={t("oversight.audit.foot", {
                          shown: n(paging.loaded),
                          total: n(paging.total ?? paging.loaded),
                        })}
                      />
                    </div>
                  );
                }}
              </QueryState>
            </Block>
          </SettingsPage>
        );
      }}
    </QueryState>
  );
}
